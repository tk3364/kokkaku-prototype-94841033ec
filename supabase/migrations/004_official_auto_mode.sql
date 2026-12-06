-- 004：気象庁の発表を取り込み、条件に合えば非常時モードへ自動で入る
-- 003 のあとに SQL Editor に貼り付けて Run する。何度流しても同じ結果になる
--
-- 入る条件（要件定義書「非常時モード」の表と同じ）
--   ・対象の県に、レベル4（危険警報）以上の大雨・土砂災害・高潮・氾濫の発表
--   ・対象の県で震度5弱以上（6時間以内の観測）
--   ・対象の海岸に津波警報・大津波警報
--   ・南海トラフ地震臨時情報（巨大地震警戒）
-- 抜けるときは自動にしない。発表が解除されたあと、デスクが「平時に戻す」を押す
-- デスクが平時に戻したあとは、同じ発表では入り直さない（新しい発表か、段階が上がったときだけ入る）

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- ───────── 1. 公式の発表（気象庁） ─────────
create table if not exists public.official_alerts (
  key             text primary key,  -- weather:230000:大雨 / river:<河川コード> / quake:<地震ID>:<県> / tsunami / nankai
  category        text not null check (category in ('weather', 'river', 'quake', 'tsunami', 'nankai')),
  hazard          text not null,     -- 大雨・土砂災害・高潮・洪水・地震・津波
  pref_code       text,
  pref_name       text,
  level           integer not null default 0, -- 警戒レベル 0〜5。地震は震度の段階 1〜9（5弱=5）。津波は 3=注意報 4=警報 5=大津波警報
  label           text not null default '',   -- 例：レベル4大雨危険警報、震度5弱
  areas           text[] not null default '{}',
  headline        text not null default '',
  active          boolean not null default false,
  report_time     timestamptz not null,
  url             text not null default '',
  triggered_level integer,           -- 非常時のきっかけにした強さ（同じ発表で何度も入らないため）
  updated_at      timestamptz not null default now()
);

-- 読んだ電文（同じものを何度も取りにいかないため）
create table if not exists public.jma_seen (
  url     text primary key,
  seen_at timestamptz not null default now()
);

-- 見張りの設定。合言葉は自動で作る。function_url は Edge Function を置いたあとに入れる
create table if not exists public.watch_config (
  id           integer primary key default 1 check (id = 1),
  enabled      boolean not null default true,
  function_url text,
  secret       text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  last_run     timestamptz,
  last_count   integer,
  last_error   text
);
insert into public.watch_config (id) values (1) on conflict (id) do nothing;

-- 非常時モードが「自動で入った」のか「デスクが入れた」のか
alter table public.app_state add column if not exists source text not null default 'manual';
alter table public.app_state add column if not exists auto_reason text not null default '';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'app_state_source_check') then
    alter table public.app_state add constraint app_state_source_check check (source in ('manual', 'auto'));
  end if;
end;
$$;

-- ───────── 2. 見える範囲 ─────────
alter table public.official_alerts enable row level security;
alter table public.jma_seen enable row level security;
alter table public.watch_config enable row level security;

drop policy if exists official_alerts_select on public.official_alerts;
create policy official_alerts_select on public.official_alerts for select to authenticated using (public.is_member());

revoke all on public.official_alerts, public.jma_seen, public.watch_config from anon, authenticated;
grant select on public.official_alerts to authenticated;
grant all on public.official_alerts, public.jma_seen, public.watch_config to service_role;

-- ───────── 3. 非常時のきっかけになる強さ（なければ null） ─────────
create or replace function public.jma_strength(p_category text, p_level integer, p_active boolean, p_time timestamptz)
returns integer
language sql
stable
set search_path = public
as $$
  select case
    when not p_active then null
    when p_category in ('weather', 'river') and p_level >= 4 then p_level
    when p_category = 'quake' and p_level >= 5 and p_time > now() - interval '6 hours'
      then case when p_level >= 7 then 5 else 4 end  -- 震度6弱以上は 5、5弱・5強は 4
    when p_category = 'tsunami' and p_level >= 4 then p_level
    when p_category = 'nankai' and p_level >= 5 then 5
    else null
  end;
$$;

-- ───────── 4. 取り込み（Edge Function から呼ぶ。service_role だけ） ─────────
create or replace function public.jma_upsert_alerts(p_alerts jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  a jsonb;
  n integer := 0;
begin
  for a in select * from jsonb_array_elements(coalesce(p_alerts, '[]'::jsonb)) loop
    insert into public.official_alerts as o
      (key, category, hazard, pref_code, pref_name, level, label, areas, headline, active, report_time, url, updated_at)
    values (
      a->>'key', a->>'category', a->>'hazard', a->>'pref_code', a->>'pref_name',
      coalesce((a->>'level')::integer, 0), coalesce(a->>'label', ''),
      coalesce(array(select jsonb_array_elements_text(coalesce(a->'areas', '[]'::jsonb))), '{}'),
      coalesce(a->>'headline', ''), coalesce((a->>'active')::boolean, false),
      (a->>'report_time')::timestamptz, coalesce(a->>'url', ''), now()
    )
    on conflict (key) do update set
      hazard = excluded.hazard, pref_name = excluded.pref_name, level = excluded.level, label = excluded.label,
      areas = excluded.areas, headline = excluded.headline, active = excluded.active,
      report_time = excluded.report_time, url = excluded.url, updated_at = now(),
      -- きっかけにならない段階まで下がったら印を外す（また上がったときに入り直せるように）
      triggered_level = case
        when public.jma_strength(excluded.category, excluded.level, excluded.active, excluded.report_time) is null then null
        else o.triggered_level
      end
    where excluded.report_time >= o.report_time; -- 古い電文で上書きしない
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ───────── 5. 判断（Edge Function が取り込みのたびに呼ぶ） ─────────
create or replace function public.jma_evaluate()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state  public.app_state;
  v_new    public.official_alerts;
  v_top    public.official_alerts;
  v_where  text;
  v_title  text;
  v_level  integer;
  v_inc    uuid;
  v_result text;
begin
  -- まだきっかけにしていない発表（新しく出た、または強さが上がった）
  select * into v_new from public.official_alerts o
  where public.jma_strength(o.category, o.level, o.active, o.report_time) is not null
    and (o.triggered_level is null
         or public.jma_strength(o.category, o.level, o.active, o.report_time) > o.triggered_level)
  order by public.jma_strength(o.category, o.level, o.active, o.report_time) desc, o.report_time desc
  limit 1;

  if v_new.key is null then
    return 'no_new';
  end if;

  -- 帯に出すのは、いま出ている中でいちばん強い発表
  select * into v_top from public.official_alerts o
  where public.jma_strength(o.category, o.level, o.active, o.report_time) is not null
  order by public.jma_strength(o.category, o.level, o.active, o.report_time) desc, o.report_time desc
  limit 1;

  v_where := concat_ws(' ', v_top.pref_name,
    case when cardinality(v_top.areas) > 1 then v_top.areas[1] || 'ほか'
         when cardinality(v_top.areas) = 1 then v_top.areas[1] end);
  if v_top.category in ('weather', 'river') then
    v_level := v_top.level;  -- 帯のレベル表示（レベル4 大雨危険警報 など）に使う
    v_title := '気象庁の発表（' || coalesce(nullif(v_where, ''), '対象地域') || '）';
  else
    v_level := null;
    v_title := '気象庁の発表：' || v_top.label || coalesce('（' || nullif(v_where, '') || '）', '');
  end if;

  select * into v_state from public.app_state where id = 1;

  if v_state.mode = 'normal' then
    insert into public.incidents (name, hazard, area)
    values (
      v_top.hazard || '（' || coalesce(v_top.pref_name, array_to_string(v_top.areas, '・')) || '）'
        || to_char(now() at time zone 'Asia/Tokyo', 'MM/DD'),
      v_top.hazard, coalesce(v_top.pref_name, '')
    )
    returning id into v_inc;
    update public.app_state
       set mode = 'emergency', source = 'auto', hazard = v_top.hazard, level = v_level,
           title = v_title, message = v_top.headline, incident_id = v_inc,
           auto_reason = v_new.key, updated_at = now(), updated_by = null
     where id = 1;
    v_result := 'entered';
  elsif v_state.source = 'auto' then
    -- 自動で入っている間は、より強い発表に合わせて帯を書き換える
    update public.app_state
       set hazard = v_top.hazard, level = v_level, title = v_title, message = v_top.headline,
           auto_reason = v_new.key, updated_at = now()
     where id = 1;
    v_result := 'updated';
  else
    -- デスクが手で入れているときは、帯はデスクに任せる（発表は公式の欄に出る）
    v_result := 'manual_kept';
  end if;

  -- いまきっかけになりうる発表すべてに「きっかけにした」印を付ける
  update public.official_alerts o
     set triggered_level = public.jma_strength(o.category, o.level, o.active, o.report_time)
   where public.jma_strength(o.category, o.level, o.active, o.report_time) is not null;

  return v_result;
end;
$$;

-- ───────── 6. デスクの切り替え：手で触ったら「デスクが入れた」扱いにする ─────────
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
       set mode = 'emergency', source = 'manual', hazard = p_hazard, level = p_level,
           title = coalesce(p_title, ''), message = coalesce(p_message, ''),
           incident_id = v_inc, updated_at = now(), updated_by = auth.uid()
     where id = 1;
    return v_inc;
  else
    update public.incidents set status = 'closed', closed_at = now()
     where id = (select incident_id from public.app_state where id = 1);
    update public.app_state
       set mode = 'normal', source = 'manual', hazard = '', level = null, title = '', message = '',
           incident_id = null, auto_reason = '', updated_at = now(), updated_by = auth.uid()
     where id = 1;
    -- いま出ている発表は「きっかけにした」扱いのまま。新しい発表か、段階が上がったときにまた入る
    update public.official_alerts o
       set triggered_level = public.jma_strength(o.category, o.level, o.active, o.report_time)
     where public.jma_strength(o.category, o.level, o.active, o.report_time) is not null;
    return null;
  end if;
end;
$$;

-- ───────── 7. 権限 ─────────
revoke execute on function public.jma_strength(text, integer, boolean, timestamptz) from public, anon;
revoke execute on function public.jma_upsert_alerts(jsonb) from public, anon, authenticated;
revoke execute on function public.jma_evaluate() from public, anon, authenticated;
revoke execute on function public.set_emergency(boolean, text, integer, text, text, text) from public, anon;
grant execute on function public.jma_strength(text, integer, boolean, timestamptz) to authenticated, service_role;
grant execute on function public.jma_upsert_alerts(jsonb) to service_role;
grant execute on function public.jma_evaluate() to service_role;
grant execute on function public.set_emergency(boolean, text, integer, text, text, text) to authenticated;

-- 発表の変化を画面へすぐ届ける
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'official_alerts') then
    alter publication supabase_realtime add table public.official_alerts;
  end if;
end;
$$;

-- ───────── 8. 1分ごとの見張りと、毎日の片付け ─────────
-- function_url が入るまでは何もしない（入れ方は SETUP.md）
select cron.schedule(
  'jma-watch',
  '* * * * *',
  $job$
    select net.http_post(
      url := c.function_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-watch-secret', c.secret),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    )
    from public.watch_config c
    where c.id = 1 and c.enabled and c.function_url is not null;
  $job$
);

select cron.schedule(
  'jma-cleanup',
  '17 4 * * *',
  $job$
    delete from public.jma_seen where seen_at < now() - interval '8 days';
    delete from public.official_alerts
     where (category = 'quake' and report_time < now() - interval '7 days')
        or (not active and updated_at < now() - interval '7 days');
    delete from cron.job_run_details where end_time < now() - interval '3 days';
  $job$
);
