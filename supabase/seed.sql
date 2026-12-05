-- お試し用：名古屋のダミーデータ。schema.sql と migrations/002 のあとに SQL Editor で Run する
-- 何度流しても重複しない（同じジャンル・同じ名前の投稿があれば入れない）
-- 消すときは：delete from posts where created_by is null;

with v (type, subtype, brand, name, area, body, lat, lng, is_public, status, review_state, confirm_count, last_confirmed_at, change_count, last_changed_at, report_count, created_at) as (values
  ('スーパー', null, 'ヤマナカ', '新栄店', '中区新栄2丁目', '食パンあり。開店直後が確実。レジは現金のみ。', 35.1662::double precision, 136.9185::double precision, true, 'ok', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '37 minutes'::timestamptz),
  ('スーパー', null, 'アピタ', '千代田橋店', '千種区千代田', '15時まで短縮営業。お一人様5点まで。', 35.1775::double precision, 136.9268::double precision, true, 'limited', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '80 minutes'::timestamptz),
  ('ガソリンスタンド', null, 'エネオス', '伏見通店', '中区錦1丁目', '給油できます。20L制限、列は1時間ほど。', 35.1703::double precision, 136.8966::double precision, true, 'limited', 'approved', 4, now() - interval '18 minutes'::timestamptz, 0, null::timestamptz, 0, now() - interval '50 minutes'::timestamptz),
  ('ガソリンスタンド', null, '出光', '金山店', '中区金山1丁目', '本日分は売り切れ。明朝入荷予定と貼り紙あり。', 35.1437::double precision, 136.9022::double precision, true, 'closed', 'approved', 0, null::timestamptz, 2, now() - interval '25 minutes'::timestamptz, 0, now() - interval '95 minutes'::timestamptz),
  ('炊き出し', null, '', '鶴舞公園 噴水前', '昭和区鶴舞1丁目', '味噌汁の炊き出し。12時から、なくなり次第終了。', 35.1549::double precision, 136.9182::double precision, true, 'ok', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '65 minutes'::timestamptz),
  ('炊き出し', null, '', '若宮大通公園', '中区栄3丁目', '町内会の方がおにぎり配布中。数に限りあり。', 35.1622::double precision, 136.9043::double precision, true, 'limited', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '22 minutes'::timestamptz),
  ('コインランドリー', null, 'マンマチャオ', '今池店', '千種区今池4丁目', '乾燥機も使えます。混雑中。', 35.1693::double precision, 136.9348::double precision, true, 'limited', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '110 minutes'::timestamptz),
  ('コインランドリー', null, '', 'ランドリー黒川', '北区黒川本通2丁目', '断水で休止中。貼り紙のみ、再開は未定。', 35.2029::double precision, 136.9103::double precision, true, 'closed', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '240 minutes'::timestamptz),
  ('温浴施設', null, 'サウナ', 'ウェルビー栄', '中区栄3丁目', '日帰り入浴やってます。タオル持参で、待ち時間あり。', 35.1645::double precision, 136.9075::double precision, true, 'limited', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '150 minutes'::timestamptz),
  ('温浴施設', null, '銭湯', '大須湯', '中区大須2丁目', '明日から再開予定。ボイラー点検が終わったそうです。', 35.1596::double precision, 136.8998::double precision, true, 'closed', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '300 minutes'::timestamptz),
  ('コンビニ', null, 'セブンイレブン', '名駅四丁目店', '中村区名駅4丁目', '営業中。おにぎりあり、数量制限あり。ATMは休止中。', 35.1706::double precision, 136.8847::double precision, true, 'limited', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '18 minutes'::timestamptz),
  ('コンビニ', null, 'ファミリーマート', '御器所店', '昭和区御器所通', '弁当売り切れ、飲料あり。次の入荷は未定とのこと。', 35.1467::double precision, 136.9268::double precision, true, 'limited', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '45 minutes'::timestamptz),
  ('ATM', null, '三菱UFJ銀行', '名古屋営業部', '中区錦3丁目', 'ATM動いてます。列は20分ほど。手数料は通常どおり。', 35.1699::double precision, 136.9065::double precision, true, 'ok', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '60 minutes'::timestamptz),
  ('ATM', null, 'ゆうちょ銀行', '大須出張所', '中区大須3丁目', '停電で休止。入口に紙が貼ってあります。', 35.1583::double precision, 136.9035::double precision, true, 'closed', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '130 minutes'::timestamptz),
  ('飲食店', null, '味噌煮込みうどん', '山本屋 栄店', '中区栄3丁目', '営業してます。メニュー限定、現金のみ。', 35.1668::double precision, 136.9068::double precision, true, 'ok', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '75 minutes'::timestamptz),
  ('飲食店', null, 'コメダ珈琲店', '伏見店', '中区栄1丁目', 'コーヒー注文で電源使えます。充電させてくれます。', 35.1676::double precision, 136.8971::double precision, true, 'ok', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '40 minutes'::timestamptz),
  ('病院', null, '', '名古屋市立大学病院', '瑞穂区瑞穂町', '外来受付してます。軽症の方は近くの診療所へ案内あり。', 35.1296::double precision, 136.9302::double precision, true, 'ok', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '55 minutes'::timestamptz),
  ('病院', null, '', 'さかえ内科', '中区栄5丁目', '本日休診。入口に貼り紙、処方は市大病院へ。', 35.1618::double precision, 136.9112::double precision, true, 'closed', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '170 minutes'::timestamptz),
  ('井戸水', null, '', '那古野神社の井戸', '中区丸の内2丁目', '使わせてもらえます。生活用水に。飲む場合は煮沸を。', 35.1769::double precision, 136.8975::double precision, true, 'ok', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '85 minutes'::timestamptz),
  ('井戸水', null, '', '個人宅の井戸', '千種区今池（非公開）', '洗濯・トイレ用に分けます。声をかけてください。', 35.1712::double precision, 136.9312::double precision, false, 'ok', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '200 minutes'::timestamptz),
  ('給水', null, '給水車', '名城公園 北園', '北区名城1丁目', '17時まで。容器持参。列は30分ほど。', 35.1872::double precision, 136.9013::double precision, true, 'limited', 'approved', 5, now() - interval '9 minutes'::timestamptz, 0, null::timestamptz, 0, now() - interval '15 minutes'::timestamptz),
  ('給水', null, '', '中村公園 北口', '中村区中村町', '給水はじまりました。一人10Lまで、夕方まで。', 35.1729::double precision, 136.8566::double precision, true, 'limited', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '33 minutes'::timestamptz),
  ('物資配布', null, '', '中区役所 ロビー', '中区栄4丁目', '毛布・カイロ配布。一家族2枚まで、夕方まで。', 35.1655::double precision, 136.9096::double precision, true, 'limited', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '28 minutes'::timestamptz),
  ('物資配布', null, '', '個人宅（おむつ）', '東区東桜（非公開）', 'おむつMサイズ未開封1パック譲ります。夕方まで在宅です。', 35.1738::double precision, 136.9138::double precision, false, 'ok', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '245 minutes'::timestamptz),
  ('トイレ', null, 'オアシス21', '地下トイレ', '東区東桜1丁目', '施設内トイレ開放中。紙もあります。', 35.1716::double precision, 136.9087::double precision, true, 'ok', 'approved', 3, now() - interval '12 minutes'::timestamptz, 0, null::timestamptz, 0, now() - interval '8 minutes'::timestamptz),
  ('トイレ', null, '', '個人宅トイレ', '昭和区御器所（非公開）', '子ども・高齢者優先で貸します。声をかけてください。夜間は不可。', 35.1489::double precision, 136.9248::double precision, false, 'ok', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '140 minutes'::timestamptz),
  ('宿泊施設', null, '名古屋東急ホテル', '栄', '中区栄4丁目', 'ロビー開放しています。充電・休憩OK。宿泊は満室。', 35.1662::double precision, 136.9103::double precision, true, 'limited', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '90 minutes'::timestamptz),
  ('宿泊施設', null, '', '個人宅の空き部屋', '中村区名駅南（非公開）', '女性・子連れ優先で1組だけ。連絡をくれた方に場所を伝えます。', 35.1648::double precision, 136.8832::double precision, false, 'ok', 'approved', 0, null::timestamptz, 0, null::timestamptz, 3, now() - interval '115 minutes'::timestamptz),
  ('避難所', null, '', '栄小学校 体育館', '中区栄2丁目', '避難所開設されてます。毛布あり。ペット同伴は入口で相談。', 35.1673::double precision, 136.9012::double precision, true, 'ok', 'approved', 2, now() - interval '25 minutes'::timestamptz, 0, null::timestamptz, 0, now() - interval '35 minutes'::timestamptz),
  ('避難所', null, '', '千種中学校', '千種区今池南', 'もう満員で入れないようです。受付で近隣の避難所を案内されました。', 35.1664::double precision, 136.9325::double precision, true, 'closed', 'approved', 0, null::timestamptz, 1, now() - interval '45 minutes'::timestamptz, 0, now() - interval '58 minutes'::timestamptz),
  ('危険地帯', '事故・規制', '', '桜通大津交差点', '中区錦3丁目', '信号が消えていて車が止まりません。歩行者は迂回してください。', 35.1712::double precision, 136.9068::double precision, true, 'closed', 'approved', 3, now() - interval '20 minutes'::timestamptz, 0, null::timestamptz, 0, now() - interval '42 minutes'::timestamptz),
  ('危険地帯', '倒壊', '', '大須商店街 仁王門通', '中区大須3丁目', 'ガラスの破片が散乱。夜は見えないので注意。', 35.1592::double precision, 136.9048::double precision, true, 'limited', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '70 minutes'::timestamptz),
  ('ライフライン', '停電', '', '覚王山の一帯', '千種区覚王山通', '朝から停電しています。信号も一部消えています。', 35.1706::double precision, 136.9487::double precision, true, 'closed', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '26 minutes'::timestamptz),
  ('ライフライン', '断水', '', '大曽根の一帯', '北区大曽根', '水が出ません。給水車の情報があれば教えてください。', 35.1916::double precision, 136.9363::double precision, true, 'limited', 'approved', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '48 minutes'::timestamptz),
  ('危険地帯', '事件', '', '金山駅 北口', '中区金山1丁目', '警察が北口を規制していて通れません。理由は分かりません。', 35.1441::double precision, 136.9007::double precision, true, 'closed', 'pending', 0, null::timestamptz, 0, null::timestamptz, 0, now() - interval '12 minutes'::timestamptz)
), ins as (
  insert into public.posts (type, subtype, brand, name, area, body, lat, lng, is_public, status, review_state, confirm_count, last_confirmed_at, change_count, last_changed_at, report_count, created_at)
  select v.* from v
  where not exists (select 1 from public.posts p where p.type = v.type and p.name = v.name)
  returning id, name
)
insert into public.comments (post_id, text, created_at)
select ins.id, c.text, c.created_at from ins join (values
  ('金山店', '明日は朝6時から並ぶ人がいるらしいです', now() - interval '20 minutes'::timestamptz),
  ('名城公園 北園', '列は今20分くらいになってました', now() - interval '5 minutes'::timestamptz),
  ('千種中学校', '東山小はまだ空きがあるそうです', now() - interval '40 minutes'::timestamptz)
) as c(name, text, created_at) on c.name = ins.name;
