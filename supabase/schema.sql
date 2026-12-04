-- ご近所情報ボード：データベース定義（Supabase の SQL Editor に貼り付けて実行する）
-- 方針
--   * 読み取りは「メンバーだけ」。URL を知られてもログインしなければ何も見えない
--   * 書き込みは全て RPC（関数）経由。5分に1回の制限と「削除依頼3件超で削除」をサーバー側で強制する
--   * 招待制：allowed_emails に登録されたアドレスだけが members になれる

-- ───────────────────────── 1. テーブル ─────────────────────────

-- 招待リスト（運営がここにメールアドレスを入れた人だけ入れる）
create table if not exists public.allowed_emails (
  email      text primary key,
  note       text default '',
  created_at timestamptz not null default now()
);

-- 実際に参加している人
create table if not exists public.members (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text not null,
  role       text not null default 'member' check (role in ('member', 'admin')),
  created_at timestamptz not null default now()
);

-- 投稿（1件の場所・1ジャンル）
create table if not exists public.posts (
  id                uuid primary key default gen_random_uuid(),
  type              text not null,
  brand             text not null default '',
  name              text not null,
  area              text not null default '',
  body              text not null,
  lat               double precision not null,
  lng               double precision not null,
  is_public         boolean not null default true,   -- false=地図に出さない（座標は保持する）
  status            text not null default 'ok' check (status in ('ok', 'limited', 'closed')),
  confirm_count     integer not null default 0,
  last_confirmed_at timestamptz,
  change_count      integer not null default 0,
  last_changed_at   timestamptz,
  report_count      integer not null default 0,
  created_at        timestamptz not null default now(),
  created_by        uuid references auth.users(id) on delete set null
);

-- 掲示板の書き込み
create table if not exists public.comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts(id) on delete cascade,
  text       text not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

-- 誰がいつどの操作をしたか（5分制限の判定と、荒らしの追跡に使う）
create table if not exists public.actions (
  id         bigserial primary key,
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('status', 'keep', 'change', 'report', 'comment')),
  created_at timestamptz not null default now()
);

create index if not exists comments_post_idx on public.comments (post_id, created_at);
create index if not exists actions_lookup_idx on public.actions (post_id, user_id, kind, created_at desc);
create index if not exists posts_created_idx  on public.posts (created_at desc);

-- ───────────────── 2. 招待制：サインアップ時にメンバー化 ─────────────────

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- 招待リストに載っているアドレスだけ members に入れる。
  -- 載っていない人はアカウントだけできるが、RLS により何も見えない。
  if exists (select 1 from public.allowed_emails a where lower(a.email) = lower(new.email)) then
    insert into public.members (user_id, email)
    values (new.id, new.email)
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 参加者かどうか
create or replace function public.is_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- メンバー表に載っているか、招待リストにメールアドレスがあれば参加者とみなす
  -- （招待より先にアカウントを作った人も、招待した時点で見られるようにする）
  select exists (select 1 from public.members m where m.user_id = auth.uid())
      or exists (
        select 1 from public.allowed_emails a
        where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      );
$$;

-- ───────────────────────── 3. RLS（行レベル保護） ─────────────────────────

alter table public.posts          enable row level security;
alter table public.comments       enable row level security;
alter table public.actions        enable row level security;
alter table public.members        enable row level security;
alter table public.allowed_emails enable row level security;

-- 読み取りはメンバーのみ。書き込みはすべて RPC 経由にするので policy は作らない
drop policy if exists posts_select    on public.posts;
drop policy if exists comments_select on public.comments;
drop policy if exists members_select  on public.members;

create policy posts_select    on public.posts    for select to authenticated using (public.is_member());
create policy comments_select on public.comments for select to authenticated using (public.is_member());
create policy members_select  on public.members  for select to authenticated using (user_id = auth.uid());

-- allowed_emails と actions は誰にも直接見せない（RPC/管理画面からのみ）

-- ───────────────────── 4. 書き込み用 RPC ─────────────────────

-- 同じ投稿の同じ項目は5分に1回まで
create or replace function public.check_cooldown(p_post uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_member() then
    raise exception 'not_a_member';
  end if;
  if exists (
    select 1 from public.actions
    where post_id = p_post and user_id = auth.uid() and kind = p_kind
      and created_at > now() - interval '5 minutes'
  ) then
    raise exception 'cooldown';
  end if;
end;
$$;

-- 投稿する。同じ場所・同じジャンル（同名 or 30m以内）が既にあれば書き込みとして統合する
create or replace function public.create_post(
  p_type text, p_brand text, p_name text, p_area text, p_body text,
  p_lat double precision, p_lng double precision,
  p_is_public boolean, p_status text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dup uuid;
  v_id  uuid;
begin
  if not public.is_member() then
    raise exception 'not_a_member';
  end if;

  select p.id into v_dup
  from public.posts p
  where p.type = p_type
    and (
      (length(trim(p_name)) > 0
       and lower(replace(p.brand || p.name, ' ', '')) = lower(replace(p_brand || p_name, ' ', '')))
      or
      -- 緯度経度から概算した距離が30m以内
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

  insert into public.posts (type, brand, name, area, body, lat, lng, is_public, status, created_by)
  values (p_type, p_brand, p_name, p_area, p_body, p_lat, p_lng, p_is_public, p_status, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- 👍継続中 / ⚠️変化あり / ✕削除依頼
create or replace function public.react_post(p_post uuid, p_kind text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reports integer;
begin
  if p_kind not in ('keep', 'change', 'report') then
    raise exception 'bad_kind';
  end if;
  perform public.check_cooldown(p_post, p_kind);

  if p_kind = 'keep' then
    update public.posts
       set confirm_count = confirm_count + 1, last_confirmed_at = now()
     where id = p_post;
  elsif p_kind = 'change' then
    update public.posts
       set change_count = change_count + 1, last_changed_at = now()
     where id = p_post;
  else
    update public.posts
       set report_count = report_count + 1
     where id = p_post
    returning report_count into v_reports;

    -- 削除依頼が3件を超えたら投稿ごと消す
    if v_reports > 3 then
      delete from public.posts where id = p_post;
      insert into public.actions (post_id, user_id, kind) values (p_post, auth.uid(), p_kind);
      return 'deleted';
    end if;
  end if;

  insert into public.actions (post_id, user_id, kind) values (p_post, auth.uid(), p_kind);
  return 'ok';
end;
$$;

-- 営業状態の変更
create or replace function public.set_post_status(p_post uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_status not in ('ok', 'limited', 'closed') then
    raise exception 'bad_status';
  end if;
  perform public.check_cooldown(p_post, 'status');
  update public.posts set status = p_status where id = p_post;
  insert into public.actions (post_id, user_id, kind) values (p_post, auth.uid(), 'status');
end;
$$;

-- 「今どう？」の書き込み
create or replace function public.add_comment(p_post uuid, p_text text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if length(trim(p_text)) = 0 then
    raise exception 'empty_text';
  end if;
  perform public.check_cooldown(p_post, 'comment');
  insert into public.comments (post_id, text, created_by)
  values (p_post, trim(p_text), auth.uid())
  returning id into v_id;
  insert into public.actions (post_id, user_id, kind) values (p_post, auth.uid(), 'comment');
  return v_id;
end;
$$;

-- この端末のユーザーが、どの投稿のどの項目をいつ操作したか（残り時間の表示用）
create or replace function public.my_recent_actions()
returns table (post_id uuid, kind text, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select a.post_id, a.kind, max(a.created_at) as created_at
  from public.actions a
  where a.user_id = auth.uid()
    and a.created_at > now() - interval '5 minutes'
  group by a.post_id, a.kind;
$$;

-- 更新をリアルタイムで配信する
alter publication supabase_realtime add table public.posts;
alter publication supabase_realtime add table public.comments;

-- ───────────────── 5. 権限（必要な分だけ明示的に与える） ─────────────────
-- 「Grant API access to new tables automatically」をONにしてもOFFにしても同じ結果になるよう、
-- ここで権限を決め直す。ログインしていない人（anon）には何も触らせない。

revoke all on public.posts, public.comments, public.members, public.actions, public.allowed_emails from anon;
revoke all on public.actions, public.allowed_emails from authenticated;

grant usage on schema public to authenticated;
grant select on public.posts, public.comments, public.members to authenticated;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.is_member() from public, anon;
revoke execute on function public.check_cooldown(uuid, text) from public, anon;
revoke execute on function public.create_post(text, text, text, text, text, double precision, double precision, boolean, text) from public, anon;
revoke execute on function public.react_post(uuid, text) from public, anon;
revoke execute on function public.set_post_status(uuid, text) from public, anon;
revoke execute on function public.add_comment(uuid, text) from public, anon;
revoke execute on function public.my_recent_actions() from public, anon;

grant execute on function public.is_member() to authenticated;
grant execute on function public.check_cooldown(uuid, text) to authenticated;
grant execute on function public.create_post(text, text, text, text, text, double precision, double precision, boolean, text) to authenticated;
grant execute on function public.react_post(uuid, text) to authenticated;
grant execute on function public.set_post_status(uuid, text) to authenticated;
grant execute on function public.add_comment(uuid, text) to authenticated;
grant execute on function public.my_recent_actions() to authenticated;
