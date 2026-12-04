-- お試し用：名古屋のダミーデータ（32件）。SQL Editor に貼って Run する
-- 消すときは：delete from posts where id in (select id from posts where created_by is null);

with seed as (
  insert into public.posts (type, brand, name, area, body, lat, lng, is_public, status, confirm_count, last_confirmed_at, change_count, last_changed_at, report_count, created_at)
  values
    ('スーパー', 'ヤマナカ', '新栄店', '中区新栄2丁目', '食パンあり。開店直後が確実。レジは現金のみ。', 35.1662, 136.9185, true, 'ok', 0, null, 0, null, 0, now() - interval '37 minutes'),
    ('スーパー', 'アピタ', '千代田橋店', '千種区千代田', '15時まで短縮営業。お一人様5点まで。', 35.1775, 136.9268, true, 'limited', 0, null, 0, null, 0, now() - interval '80 minutes'),
    ('ガソリンスタンド', 'エネオス', '伏見通店', '中区錦1丁目', '給油できます。20L制限、列は1時間ほど。', 35.1703, 136.8966, true, 'limited', 4, now() - interval '18 minutes', 0, null, 0, now() - interval '50 minutes'),
    ('ガソリンスタンド', '出光', '金山店', '中区金山1丁目', '本日分は売り切れ。明朝入荷予定と貼り紙あり。', 35.1437, 136.9022, true, 'closed', 0, null, 2, now() - interval '25 minutes', 0, now() - interval '95 minutes'),
    ('炊き出し', '', '鶴舞公園 噴水前', '昭和区鶴舞1丁目', '味噌汁の炊き出し。12時から、なくなり次第終了。', 35.1549, 136.9182, true, 'ok', 0, null, 0, null, 0, now() - interval '65 minutes'),
    ('炊き出し', '', '若宮大通公園', '中区栄3丁目', '町内会の方がおにぎり配布中。数に限りあり。', 35.1622, 136.9043, true, 'limited', 0, null, 0, null, 0, now() - interval '22 minutes'),
    ('コインランドリー', 'マンマチャオ', '今池店', '千種区今池4丁目', '乾燥機も使えます。混雑中。', 35.1693, 136.9348, true, 'limited', 0, null, 0, null, 0, now() - interval '110 minutes'),
    ('コインランドリー', '', 'ランドリー黒川', '北区黒川本通2丁目', '断水で休止中。貼り紙のみ、再開は未定。', 35.2029, 136.9103, true, 'closed', 0, null, 0, null, 0, now() - interval '240 minutes'),
    ('温浴施設', 'サウナ', 'ウェルビー栄', '中区栄3丁目', '日帰り入浴やってます。タオル持参で、待ち時間あり。', 35.1645, 136.9075, true, 'limited', 0, null, 0, null, 0, now() - interval '150 minutes'),
    ('温浴施設', '銭湯', '大須湯', '中区大須2丁目', '明日から再開予定。ボイラー点検が終わったそうです。', 35.1596, 136.8998, true, 'closed', 0, null, 0, null, 0, now() - interval '300 minutes'),
    ('コンビニ', 'セブンイレブン', '名駅四丁目店', '中村区名駅4丁目', '営業中。おにぎりあり、数量制限あり。ATMは休止中。', 35.1706, 136.8847, true, 'limited', 0, null, 0, null, 0, now() - interval '18 minutes'),
    ('コンビニ', 'ファミリーマート', '御器所店', '昭和区御器所通', '弁当売り切れ、飲料あり。次の入荷は未定とのこと。', 35.1467, 136.9268, true, 'limited', 0, null, 0, null, 0, now() - interval '45 minutes'),
    ('ATM', '三菱UFJ銀行', '名古屋営業部', '中区錦3丁目', 'ATM動いてます。列は20分ほど。手数料は通常どおり。', 35.1699, 136.9065, true, 'ok', 0, null, 0, null, 0, now() - interval '60 minutes'),
    ('ATM', 'ゆうちょ銀行', '大須出張所', '中区大須3丁目', '停電で休止。入口に紙が貼ってあります。', 35.1583, 136.9035, true, 'closed', 0, null, 0, null, 0, now() - interval '130 minutes'),
    ('飲食店', '味噌煮込みうどん', '山本屋 栄店', '中区栄3丁目', '営業してます。メニュー限定、現金のみ。', 35.1668, 136.9068, true, 'ok', 0, null, 0, null, 0, now() - interval '75 minutes'),
    ('飲食店', 'コメダ珈琲店', '伏見店', '中区栄1丁目', 'コーヒー注文で電源使えます。充電させてくれます。', 35.1676, 136.8971, true, 'ok', 0, null, 0, null, 0, now() - interval '40 minutes'),
    ('病院', '', '名古屋市立大学病院', '瑞穂区瑞穂町', '外来受付してます。軽症の方は近くの診療所へ案内あり。', 35.1296, 136.9302, true, 'ok', 0, null, 0, null, 0, now() - interval '55 minutes'),
    ('病院', '', 'さかえ内科', '中区栄5丁目', '本日休診。入口に貼り紙、処方は市大病院へ。', 35.1618, 136.9112, true, 'closed', 0, null, 0, null, 0, now() - interval '170 minutes'),
    ('井戸水', '', '那古野神社の井戸', '中区丸の内2丁目', '使わせてもらえます。生活用水に。飲む場合は煮沸を。', 35.1769, 136.8975, true, 'ok', 0, null, 0, null, 0, now() - interval '85 minutes'),
    ('井戸水', '', '個人宅の井戸', '千種区今池（非公開）', '洗濯・トイレ用に分けます。声をかけてください。', 35.1712, 136.9312, false, 'ok', 0, null, 0, null, 0, now() - interval '200 minutes'),
    ('給水', '給水車', '名城公園 北園', '北区名城1丁目', '17時まで。容器持参。列は30分ほど。', 35.1872, 136.9013, true, 'limited', 5, now() - interval '9 minutes', 0, null, 0, now() - interval '15 minutes'),
    ('給水', '', '中村公園 北口', '中村区中村町', '給水はじまりました。一人10Lまで、夕方まで。', 35.1729, 136.8566, true, 'limited', 0, null, 0, null, 0, now() - interval '33 minutes'),
    ('物資配布', '', '中区役所 ロビー', '中区栄4丁目', '毛布・カイロ配布。一家族2枚まで、夕方まで。', 35.1655, 136.9096, true, 'limited', 0, null, 0, null, 0, now() - interval '28 minutes'),
    ('物資配布', '', '個人宅（おむつ）', '東区東桜（非公開）', 'おむつMサイズ未開封1パック譲ります。夕方まで在宅です。', 35.1738, 136.9138, false, 'ok', 0, null, 0, null, 0, now() - interval '245 minutes'),
    ('トイレ', 'オアシス21', '地下トイレ', '東区東桜1丁目', '施設内トイレ開放中。紙もあります。', 35.1716, 136.9087, true, 'ok', 3, now() - interval '12 minutes', 0, null, 0, now() - interval '8 minutes'),
    ('トイレ', '', '個人宅トイレ', '昭和区御器所（非公開）', '子ども・高齢者優先で貸します。声をかけてください。夜間は不可。', 35.1489, 136.9248, false, 'ok', 0, null, 0, null, 0, now() - interval '140 minutes'),
    ('宿泊施設', '名古屋東急ホテル', '栄', '中区栄4丁目', 'ロビー開放しています。充電・休憩OK。宿泊は満室。', 35.1662, 136.9103, true, 'limited', 0, null, 0, null, 0, now() - interval '90 minutes'),
    ('宿泊施設', '', '個人宅の空き部屋', '中村区名駅南（非公開）', '女性・子連れ優先で1組だけ。連絡をくれた方に場所を伝えます。', 35.1648, 136.8832, false, 'ok', 0, null, 0, null, 3, now() - interval '115 minutes'),
    ('避難所', '', '栄小学校 体育館', '中区栄2丁目', '避難所開設されてます。毛布あり。ペット同伴は入口で相談。', 35.1673, 136.9012, true, 'ok', 2, now() - interval '25 minutes', 0, null, 0, now() - interval '35 minutes'),
    ('避難所', '', '千種中学校', '千種区今池南', 'もう満員で入れないようです。受付で近隣の避難所を案内されました。', 35.1664, 136.9325, true, 'closed', 0, null, 1, now() - interval '45 minutes', 0, now() - interval '58 minutes'),
    ('危険地帯', '', '桜通大津交差点', '中区錦3丁目', '信号が消えていて車が止まりません。歩行者は迂回してください。', 35.1712, 136.9068, true, 'closed', 3, now() - interval '20 minutes', 0, null, 0, now() - interval '42 minutes'),
    ('危険地帯', '', '大須商店街 仁王門通', '中区大須3丁目', 'ガラスの破片が散乱。夜は見えないので注意。', 35.1592, 136.9048, true, 'limited', 0, null, 0, null, 0, now() - interval '70 minutes')
  returning id, name
)
insert into public.comments (post_id, text, created_at)
select seed.id, c.text, c.created_at from seed join (values
  ('金山店', '明日は朝6時から並ぶ人がいるらしいです', now() - interval '20 minutes'),
  ('名城公園 北園', '列は今20分くらいになってました', now() - interval '5 minutes'),
  ('千種中学校', '東山小はまだ空きがあるそうです', now() - interval '40 minutes')
) as c(name, text, created_at) on c.name = seed.name;
