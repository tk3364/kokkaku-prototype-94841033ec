-- 002：危険の種類・ライフライン・事件の承認制・役割（記者・デスク）
-- schema.sql を流したあとに、SQL Editor に貼り付けて Run する。何度流しても同じ結果になる

-- ───────── 1. 列と役割 ─────────
alter table public.posts add column if not exists subtype text;
alter table public.posts add column if not exists review_state text not null default 'approved';
alter table public.posts drop constraint if exists posts_review_state_check;
alter table public.posts add constraint posts_review_state_check
  check (review_state in ('pending', 'approved', 'rejected'));

alter table public.members drop constraint if exists members_role_check;
alter table public.members add constraint members_role_check
  check (role in ('member', 'reporter', 'desk', 'admin'));

-- 記者・デスク・管理者か
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members m
    where m.user_id = auth.uid() and m.role in ('reporter', 'desk', 'admin')
  );
$$;

-- 自分の役割（画面の出し分け用。守りはRLSと関数側で行う）
create or replace function public.my_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select m.role from public.members m where m.user_id = auth.uid()),
    case when public.is_member() then 'member' end
  );
$$;

-- ───────── 2. 見える範囲 ─────────
-- 承認済みの投稿は参加者全員に。確認待ち・非公開は、投稿した本人と記者・デスクだけに見える
drop policy if exists posts_select on public.posts;
create policy posts_select on public.posts for select to authenticated
  using (
    public.is_member()
    and (review_state = 'approved' or created_by = auth.uid() or public.is_staff())
  );

-- 書き込みも、元の投稿が見える人にだけ見せる
drop policy if exists comments_select on public.comments;
create policy comments_select on public.comments for select to authenticated
  using (
    public.is_member()
    and exists (select 1 from public.posts p where p.id = comments.post_id)
  );

-- ───────── 3. 投稿の関数（種類つき） ─────────
drop function if exists public.create_post(text, text, text, text, text, double precision, double precision, boolean, text);

create or replace function public.create_post(
  p_type text, p_subtype text, p_brand text, p_name text, p_area text, p_body text,
  p_lat double precision, p_lng double precision,
  p_is_public boolean, p_status text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub    text := nullif(trim(coalesce(p_subtype, '')), '');
  v_review text;
  v_dup    uuid;
  v_id     uuid;
begin
  if not public.is_member() then
    raise exception 'not_a_member';
  end if;

  if p_type = '危険地帯' then
    if v_sub is null or v_sub not in ('浸水・冠水', '土砂', '倒壊', '火災・煙', '事故・規制', '事件', 'その他') then
      raise exception 'bad_subtype';
    end if;
  elsif p_type = 'ライフライン' then
    if v_sub is null or v_sub not in ('停電', '断水', 'ガス', '通信') then
      raise exception 'bad_subtype';
    end if;
  else
    v_sub := null;
  end if;

  -- 事件は承認制。記者・デスクが自分で出す場合は確認済みとして扱う
  v_review := case
    when p_type = '危険地帯' and v_sub = '事件' and not public.is_staff() then 'pending'
    else 'approved'
  end;

  -- 同じ場所・同じジャンル・同じ種類（同名 or 30m以内）が既にあれば、書き込みとして統合する。
  -- 確認待ちの投稿は、公開済みの投稿に混ざって先に出ないよう、統合しない
  if v_review = 'approved' then
    select p.id into v_dup
    from public.posts p
    where p.type = p_type
      and coalesce(p.subtype, '') = coalesce(v_sub, '')
      and p.review_state = 'approved'
      and (
        (length(trim(p_name)) > 0
         and lower(replace(p.brand || p.name, ' ', '')) = lower(replace(p_brand || p_name, ' ', '')))
        or
        (6371000 * 2 * asin(sqrt(
           power(sin(radians(p.lat - p_lat) / 2), 2) +
           cos(radians(p_lat)) * cos(radians(p.lat)) *
           power(sin(radians(p.lng - p_lng) / 2), 2)
         ))) <= 30
      )
    limit 1;

    if v_dup is not null then
      update public.posts set status = p_status where id = v_dup;
      insert into public.comments (post_id, text, created_by) values (v_dup, p_body, auth.uid());
      return v_dup;
    end if;
  end if;

  insert into public.posts (type, subtype, brand, name, area, body, lat, lng, is_public, status, review_state, created_by)
  values (p_type, v_sub, p_brand, p_name, p_area, p_body, p_lat, p_lng, p_is_public, p_status, v_review, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- 記者・デスクが事件の投稿を公開する／しない
create or replace function public.review_post(p_post uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_staff() then
    raise exception 'not_staff';
  end if;
  update public.posts
     set review_state = case when p_approve then 'approved' else 'rejected' end
   where id = p_post;
end;
$$;

-- ───────── 4. 権限 ─────────
revoke execute on function public.is_staff() from public, anon;
revoke execute on function public.my_role() from public, anon;
revoke execute on function public.create_post(text, text, text, text, text, text, double precision, double precision, boolean, text) from public, anon;
revoke execute on function public.review_post(uuid, boolean) from public, anon;

grant execute on function public.is_staff() to authenticated;
grant execute on function public.my_role() to authenticated;
grant execute on function public.create_post(text, text, text, text, text, text, double precision, double precision, boolean, text) to authenticated;
grant execute on function public.review_post(uuid, boolean) to authenticated;

-- ───────── 5. 既存データの手当て（お試しデータ） ─────────
update public.posts set subtype = '事故・規制'
 where type = '危険地帯' and name = '桜通大津交差点' and subtype is null;
update public.posts set subtype = '倒壊'
 where type = '危険地帯' and name = '大須商店街 仁王門通' and subtype is null;
update public.posts set subtype = 'その他'
 where type = '危険地帯' and subtype is null;

insert into public.posts (type, subtype, brand, name, area, body, lat, lng, is_public, status, created_at)
select 'ライフライン', '停電', '', '覚王山の一帯', '千種区覚王山通',
       '朝から停電しています。信号も一部消えています。', 35.1706, 136.9487, true, 'closed', now() - interval '26 minutes'
where not exists (select 1 from public.posts where type = 'ライフライン' and name = '覚王山の一帯');

insert into public.posts (type, subtype, brand, name, area, body, lat, lng, is_public, status, created_at)
select 'ライフライン', '断水', '', '大曽根の一帯', '北区大曽根',
       '水が出ません。給水車の情報があれば教えてください。', 35.1916, 136.9363, true, 'limited', now() - interval '48 minutes'
where not exists (select 1 from public.posts where type = 'ライフライン' and name = '大曽根の一帯');
