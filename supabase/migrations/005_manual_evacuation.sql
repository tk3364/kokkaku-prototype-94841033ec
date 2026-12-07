-- 005：市町村の避難情報を、デスクが手で「公式の発表」の欄に載せる
-- 004 のあとに SQL Editor に貼り付けて Run する。何度流しても同じ結果になる
--
-- 避難情報（高齢者等避難・避難指示・緊急安全確保）を機械で受け取るには Lアラートが要る。
-- それまでのつなぎとして、デスクが市町村の発表を確かめて載せる。
-- 載せても非常時モードには自動で入らない（入れるかどうかはデスクが 🚨 で決める）

-- 種類に「避難情報（evac）」を足す
alter table public.official_alerts drop constraint if exists official_alerts_category_check;
alter table public.official_alerts add constraint official_alerts_category_check
  check (category in ('weather', 'river', 'quake', 'tsunami', 'nankai', 'evac'));

-- 発表した機関（避難情報は市町村名）と、載せた人
alter table public.official_alerts add column if not exists source_name text not null default '';
alter table public.official_alerts add column if not exists entered_by uuid;

-- 載せる（同じ市町村は1件にまとめ、新しい内容で上書きする）。デスク・管理者だけ
create or replace function public.add_evacuation(
  p_pref text, p_city text, p_level integer, p_areas text, p_url text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_key text;
  v_city text := btrim(coalesce(p_city, ''));
  v_label text;
begin
  if not public.is_desk() then
    raise exception 'not_desk';
  end if;
  v_code := case p_pref when '愛知県' then '230000' when '岐阜県' then '210000' when '三重県' then '240000' end;
  v_label := case p_level when 3 then 'レベル3高齢者等避難' when 4 then 'レベル4避難指示' when 5 then 'レベル5緊急安全確保' end;
  if v_code is null or v_label is null or v_city = '' or length(v_city) > 40 then
    raise exception 'bad_evac';
  end if;
  v_key := 'evac:' || v_code || ':' || v_city;

  insert into public.official_alerts as o
    (key, category, hazard, pref_code, pref_name, level, label, areas, headline,
     active, report_time, url, source_name, entered_by, updated_at)
  values
    (v_key, 'evac', '避難', v_code, p_pref, p_level, v_label,
     array(select btrim(x) from regexp_split_to_table(left(coalesce(p_areas, ''), 300), '[、,，\s]+') x where btrim(x) <> ''),
     '', true, now(), left(btrim(coalesce(p_url, '')), 500), v_city, auth.uid(), now())
  on conflict (key) do update set
    level = excluded.level,
    label = excluded.label,
    areas = excluded.areas,
    active = true,
    report_time = excluded.report_time,
    url = excluded.url,
    entered_by = excluded.entered_by,
    updated_at = now();
  return v_key;
end;
$$;

-- 解除された（欄から消す）。デスク・管理者だけ
create or replace function public.clear_evacuation(p_key text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_desk() then
    raise exception 'not_desk';
  end if;
  update public.official_alerts
     set active = false, entered_by = auth.uid(), updated_at = now()
   where key = p_key and category = 'evac';
end;
$$;

revoke execute on function public.add_evacuation(text, text, integer, text, text) from public, anon;
revoke execute on function public.clear_evacuation(text) from public, anon;
grant execute on function public.add_evacuation(text, text, integer, text, text) to authenticated;
grant execute on function public.clear_evacuation(text) to authenticated;
