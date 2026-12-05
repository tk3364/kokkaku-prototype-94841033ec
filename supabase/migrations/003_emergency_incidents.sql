-- 003：非常時モード（デスクが手で切り替え）と、事象の登録・投稿の紐づけ
-- 002 のあとに SQL Editor に貼り付けて Run する。何度流しても同じ結果になる

-- ───────── 1. 事象 ─────────
create table if not exists public.incidents (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  hazard     text not null,
  area       text not null default '',
  status     text not null default 'active' check (status in ('active', 'closed')),
  started_at timestamptz not null default now(),
  closed_at  timestamptz,
  created_by uuid references auth.users(id) on delete set null
);

alter table public.posts add column if not exists incident_id uuid references public.incidents(id) on delete set null;
create index if not exists posts_incident_idx on public.posts (incident_id);

-- ───────── 2. 非常時モード（1行だけの表） ─────────
create table if not exists public.app_state (
  id          integer primary key default 1 check (id = 1),
  mode        text not null default 'normal' check (mode in ('normal', 'emergency')),
  hazard      text not null default '',
  level       integer check (level between 2 and 5),
  title       text not null default '',
  message     text not null default '',
  incident_id uuid references public.incidents(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) on delete set null
);
insert into public.app_state (id) values (1) on conflict (id) do nothing;

-- デスク・管理者か（非常時モードの切り替えと事象の登録ができる）
create or replace function public.is_desk()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members m
    where m.user_id = auth.uid() and m.role in ('desk', 'admin')
  );
$$;

-- ───────── 3. 見える範囲 ─────────
alter table public.incidents enable row level security;
alter table public.app_state enable row level security;

drop policy if exists incidents_select on public.incidents;
drop policy if exists app_state_select on public.app_state;
create policy incidents_select on public.incidents for select to authenticated using (public.is_member());
create policy app_state_select on public.app_state for select to authenticated using (public.is_member());

revoke all on public.incidents, public.app_state from anon;
grant select on public.incidents, public.app_state to authenticated;

-- ───────── 4. 非常時モードの切り替え（デスク・管理者のみ） ─────────
-- 非常時にするときは事象を1つ立てる（既に立っている事象を使うことも可）。平時に戻すと事象を閉じる
create or replace function public.set_emergency(
  p_on boolean, p_hazard text, p_level integer, p_title text, p_message text, p_area text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inc uuid;
begin
  if not public.is_desk() then
    raise exception 'not_desk';
  end if;

  if p_on then
    select incident_id into v_inc from public.app_state where id = 1;
    if v_inc is null then
      insert into public.incidents (name, hazard, area, created_by)
      values (coalesce(nullif(trim(p_title), ''), p_hazard), p_hazard, coalesce(p_area, ''), auth.uid())
      returning id into v_inc;
    else
      update public.incidents
         set name = coalesce(nullif(trim(p_title), ''), name), hazard = p_hazard
       where id = v_inc;
    end if;
    update public.app_state
       set mode = 'emergency', hazard = p_hazard, level = p_level,
           title = coalesce(p_title, ''), message = coalesce(p_message, ''),
           incident_id = v_inc, updated_at = now(), updated_by = auth.uid()
     where id = 1;
    return v_inc;
  else
    update public.incidents set status = 'closed', closed_at = now()
     where id = (select incident_id from public.app_state where id = 1);
    update public.app_state
       set mode = 'normal', hazard = '', level = null, title = '', message = '',
           incident_id = null, updated_at = now(), updated_by = auth.uid()
     where id = 1;
    return null;
  end if;
end;
$$;

-- ───────── 5. 投稿：非常時は今の事象に自動で紐づける ─────────
-- 002 の create_post（10引数）を、事象つきの版に置き換える。呼び出し側は今までどおりでよい
drop function if exists public.create_post(text, text, text, text, text, text, double precision, double precision, boolean, text);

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
  v_inc    uuid;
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

  v_review := case
    when p_type = '危険地帯' and v_sub = '事件' and not public.is_staff() then 'pending'
    else 'approved'
  end;

  -- 非常時モード中は、そのとき立っている事象に紐づける
  select case when mode = 'emergency' then incident_id end into v_inc from public.app_state where id = 1;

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
      update public.posts set status = p_status, incident_id = coalesce(incident_id, v_inc) where id = v_dup;
      insert into public.comments (post_id, text, created_by) values (v_dup, p_body, auth.uid());
      return v_dup;
    end if;
  end if;

  insert into public.posts (type, subtype, brand, name, area, body, lat, lng, is_public, status, review_state, incident_id, created_by)
  values (p_type, v_sub, p_brand, p_name, p_area, p_body, p_lat, p_lng, p_is_public, p_status, v_review, v_inc, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- ───────── 6. 権限とリアルタイム配信 ─────────
revoke execute on function public.is_desk() from public, anon;
revoke execute on function public.set_emergency(boolean, text, integer, text, text, text) from public, anon;
revoke execute on function public.create_post(text, text, text, text, text, text, double precision, double precision, boolean, text) from public, anon;
grant execute on function public.is_desk() to authenticated;
grant execute on function public.set_emergency(boolean, text, integer, text, text, text) to authenticated;
grant execute on function public.create_post(text, text, text, text, text, text, double precision, double precision, boolean, text) to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'app_state') then
    alter publication supabase_realtime add table public.app_state;
  end if;
end;
$$;
