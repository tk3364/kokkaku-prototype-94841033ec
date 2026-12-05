// ダミーデータ：名古屋市中心部の周辺に34件（17種類×2件、非公開4件を含む）
// 位置(lat/lng)は全件で必ず保持する。isPublic=false は「地図に出さない」だけで座標は消えない。
// 見出しは「brand（ブランド） name（店舗名） area（所在地）」の3点で構成する。
// body は掲示板の1件目の書き込み。以降の書き込みは comments に積み上がる。
// status: 'ok'=営業中・利用可 / 'limited'=制限あり / 'closed'=休止・閉鎖
// confirmCount/lastConfirmedAt=👍継続中、changeCount/lastChangedAt=⚠️変化あり（コメントとは独立）、
// reportCount=✕削除依頼（3件を超えたら削除）

// 種類は絵文字＋文字ラベルを必ずセットで表示する（ノンバーバル＋ユニバーサルデザイン）
export const TYPE_ORDER = [
  'スーパー',
  'ガソリンスタンド',
  '炊き出し',
  'コインランドリー',
  '温浴施設',
  'コンビニ',
  'ATM',
  '飲食店',
  '病院',
  '井戸水',
  '給水',
  '物資配布',
  'トイレ',
  '宿泊施設',
  '避難所',
  'ライフライン',
  '危険地帯',
]

export const TYPE_EMOJI = {
  スーパー: '🛒',
  ガソリンスタンド: '⛽',
  炊き出し: '🍲',
  コインランドリー: '🧺',
  温浴施設: '♨️',
  コンビニ: '🏪',
  ATM: '🏧',
  飲食店: '🍴',
  病院: '🏥',
  井戸水: '💧',
  給水: '🚰',
  物資配布: '📦',
  トイレ: '🚻',
  宿泊施設: '🛏️',
  避難所: '🏫',
  ライフライン: '🔌',
  危険地帯: '⛔',
}

// 営業状態。色だけに頼らず「●＋文字ラベル」で必ず表示する
export const STATUS_META = {
  ok: { label: '営業中・利用可', dot: '#6A9F76', text: '#3D6647' },
  limited: { label: '制限あり', dot: '#E9C46A', text: '#A38A3B' },
  closed: { label: '休止・閉鎖', dot: '#E63946', text: '#9E2A35' },
}

// 色は「系統」の補助表示（意味の主役は絵文字＋文字）。拡張パレットから系統ごとに1色ずつ割り当てる。
// 赤の系統は危険地帯だけに使い、いちばん目立たせる。
// 塗りは各系統の基本段、ピンの縁は同じ系統の濃い段。
const COLOR_WATER = '#457B9D' // 水：給水・井戸水（紺の中段）
const COLOR_FOOD = '#6A9F76' // 食：スーパー・コンビニ・飲食店・炊き出し（緑）
const COLOR_HYGIENE = '#5FA8AB' // 衛生：トイレ・ランドリー・温浴（青緑）
const COLOR_MEDICAL = '#1D3557' // 医療：病院（紺の濃い段）
const COLOR_MONEY = '#E9C46A' // 燃料・お金：ガソリン・ATM（黄）
const COLOR_SUPPLY = '#F08A4B' // 物資（橙）
const COLOR_STAY = '#6C7A80' // 滞在：宿泊・避難所（灰）
const COLOR_LIFELINE = '#A38A3B' // ライフライン：停電・断水・ガス・通信（黄の濃い段）
const COLOR_DANGER = '#E63946' // 危険：近づかない方がよい場所（赤・最優先）

export const TYPE_COLORS = {
  スーパー: COLOR_FOOD,
  ガソリンスタンド: COLOR_MONEY,
  炊き出し: COLOR_FOOD,
  コインランドリー: COLOR_HYGIENE,
  温浴施設: COLOR_HYGIENE,
  コンビニ: COLOR_FOOD,
  ATM: COLOR_MONEY,
  飲食店: COLOR_FOOD,
  病院: COLOR_MEDICAL,
  井戸水: COLOR_WATER,
  給水: COLOR_WATER,
  物資配布: COLOR_SUPPLY,
  トイレ: COLOR_HYGIENE,
  宿泊施設: COLOR_STAY,
  避難所: COLOR_STAY,
  ライフライン: COLOR_LIFELINE,
  危険地帯: COLOR_DANGER,
}

// ピンの縁（同じ系統の濃い段）。地図の上で輪郭をはっきりさせる
const EDGE = {
  [COLOR_WATER]: '#1D3557',
  [COLOR_FOOD]: '#3D6647',
  [COLOR_HYGIENE]: '#2F6F73',
  [COLOR_MEDICAL]: '#2B2F36',
  [COLOR_MONEY]: '#A38A3B',
  [COLOR_SUPPLY]: '#A8552E',
  [COLOR_STAY]: '#2B2F36',
  [COLOR_LIFELINE]: '#2B2F36',
  [COLOR_DANGER]: '#9E2A35',
}

export const TYPE_EDGES = Object.fromEntries(
  Object.entries(TYPE_COLORS).map(([type, color]) => [type, EDGE[color]]),
)

// 危険地帯とライフラインは「種類」を選ぶ。地図のピンは種類の絵文字で描き、一覧には文字でも出す
// 危険地帯の「事件」は承認制：記者・デスクが確認するまで、投稿した本人と記者・デスクにしか見えない
export const SUBTYPES = {
  危険地帯: [
    { key: '浸水・冠水', emoji: '🌊' },
    { key: '土砂', emoji: '⛰️' },
    { key: '倒壊', emoji: '🏚️' },
    { key: '火災・煙', emoji: '🔥' },
    { key: '事故・規制', emoji: '🚧' },
    { key: '事件', emoji: '🚨' },
    { key: 'その他', emoji: '⛔' },
  ],
  ライフライン: [
    { key: '停電', emoji: '⚡' },
    { key: '断水', emoji: '🚱' },
    { key: 'ガス', emoji: '💨' },
    { key: '通信', emoji: '📶' },
  ],
}

export const REVIEWED_SUBTYPES = ['事件']

export function subtypeEmoji(type, subtype) {
  return (SUBTYPES[type] || []).find((s) => s.key === subtype)?.emoji || null
}

// 状態（ok / limited / closed）の呼び方はジャンルで変える。保存する値は共通
const STATUS_WORDS = {
  危険地帯: { ok: '解消', limited: '注意', closed: '危険・通行止め' },
  ライフライン: { ok: '復旧', limited: '一部で停止', closed: '停止中' },
}

export function statusLabel(type, status) {
  return STATUS_WORDS[type]?.[status] || STATUS_META[status]?.label || STATUS_META.ok.label
}

const now = Date.now()
const ago = (min) => now - min * 60000

export const initialPosts = [
  // ---- スーパー ----
  { id: 'p01', type: 'スーパー', brand: 'ヤマナカ', name: '新栄店', area: '中区新栄2丁目', body: '食パンあり。開店直後が確実。レジは現金のみ。', lat: 35.1662, lng: 136.9185, isPublic: true, createdAt: ago(37), status: 'ok' },
  { id: 'p02', type: 'スーパー', brand: 'アピタ', name: '千代田橋店', area: '千種区千代田', body: '15時まで短縮営業。お一人様5点まで。', lat: 35.1775, lng: 136.9268, isPublic: true, createdAt: ago(80), status: 'limited' },

  // ---- ガソリンスタンド ----
  { id: 'p03', type: 'ガソリンスタンド', brand: 'エネオス', name: '伏見通店', area: '中区錦1丁目', body: '給油できます。20L制限、列は1時間ほど。', lat: 35.1703, lng: 136.8966, isPublic: true, createdAt: ago(50), status: 'limited', confirmCount: 4, lastConfirmedAt: ago(18) },
  { id: 'p04', type: 'ガソリンスタンド', brand: '出光', name: '金山店', area: '中区金山1丁目', body: '本日分は売り切れ。明朝入荷予定と貼り紙あり。', lat: 35.1437, lng: 136.9022, isPublic: true, createdAt: ago(95), status: 'closed', changeCount: 2, lastChangedAt: ago(25), comments: [{ id: 'c1', text: '明日は朝6時から並ぶ人がいるらしいです', createdAt: ago(20) }] },

  // ---- 炊き出し ----
  { id: 'p05', type: '炊き出し', brand: '', name: '鶴舞公園 噴水前', area: '昭和区鶴舞1丁目', body: '味噌汁の炊き出し。12時から、なくなり次第終了。', lat: 35.1549, lng: 136.9182, isPublic: true, createdAt: ago(65), status: 'ok' },
  { id: 'p06', type: '炊き出し', brand: '', name: '若宮大通公園', area: '中区栄3丁目', body: '町内会の方がおにぎり配布中。数に限りあり。', lat: 35.1622, lng: 136.9043, isPublic: true, createdAt: ago(22), status: 'limited' },

  // ---- コインランドリー ----
  { id: 'p07', type: 'コインランドリー', brand: 'マンマチャオ', name: '今池店', area: '千種区今池4丁目', body: '乾燥機も使えます。混雑中。', lat: 35.1693, lng: 136.9348, isPublic: true, createdAt: ago(110), status: 'limited' },
  { id: 'p08', type: 'コインランドリー', brand: '', name: 'ランドリー黒川', area: '北区黒川本通2丁目', body: '断水で休止中。貼り紙のみ、再開は未定。', lat: 35.2029, lng: 136.9103, isPublic: true, createdAt: ago(240), status: 'closed' },

  // ---- 温浴施設 ----
  { id: 'p09', type: '温浴施設', brand: 'サウナ', name: 'ウェルビー栄', area: '中区栄3丁目', body: '日帰り入浴やってます。タオル持参で、待ち時間あり。', lat: 35.1645, lng: 136.9075, isPublic: true, createdAt: ago(150), status: 'limited' },
  { id: 'p10', type: '温浴施設', brand: '銭湯', name: '大須湯', area: '中区大須2丁目', body: '明日から再開予定。ボイラー点検が終わったそうです。', lat: 35.1596, lng: 136.8998, isPublic: true, createdAt: ago(300), status: 'closed' },

  // ---- コンビニ ----
  { id: 'p11', type: 'コンビニ', brand: 'セブンイレブン', name: '名駅四丁目店', area: '中村区名駅4丁目', body: '営業中。おにぎりあり、数量制限あり。ATMは休止中。', lat: 35.1706, lng: 136.8847, isPublic: true, createdAt: ago(18), status: 'limited' },
  { id: 'p12', type: 'コンビニ', brand: 'ファミリーマート', name: '御器所店', area: '昭和区御器所通', body: '弁当売り切れ、飲料あり。次の入荷は未定とのこと。', lat: 35.1467, lng: 136.9268, isPublic: true, createdAt: ago(45), status: 'limited' },

  // ---- ATM ----
  { id: 'p13', type: 'ATM', brand: '三菱UFJ銀行', name: '名古屋営業部', area: '中区錦3丁目', body: 'ATM動いてます。列は20分ほど。手数料は通常どおり。', lat: 35.1699, lng: 136.9065, isPublic: true, createdAt: ago(60), status: 'ok' },
  { id: 'p14', type: 'ATM', brand: 'ゆうちょ銀行', name: '大須出張所', area: '中区大須3丁目', body: '停電で休止。入口に紙が貼ってあります。', lat: 35.1583, lng: 136.9035, isPublic: true, createdAt: ago(130), status: 'closed' },

  // ---- 飲食店 ----
  { id: 'p15', type: '飲食店', brand: '味噌煮込みうどん', name: '山本屋 栄店', area: '中区栄3丁目', body: '営業してます。メニュー限定、現金のみ。', lat: 35.1668, lng: 136.9068, isPublic: true, createdAt: ago(75), status: 'ok' },
  { id: 'p16', type: '飲食店', brand: 'コメダ珈琲店', name: '伏見店', area: '中区栄1丁目', body: 'コーヒー注文で電源使えます。充電させてくれます。', lat: 35.1676, lng: 136.8971, isPublic: true, createdAt: ago(40), status: 'ok' },

  // ---- 病院 ----
  { id: 'p17', type: '病院', brand: '', name: '名古屋市立大学病院', area: '瑞穂区瑞穂町', body: '外来受付してます。軽症の方は近くの診療所へ案内あり。', lat: 35.1296, lng: 136.9302, isPublic: true, createdAt: ago(55), status: 'ok' },
  { id: 'p18', type: '病院', brand: '', name: 'さかえ内科', area: '中区栄5丁目', body: '本日休診。入口に貼り紙、処方は市大病院へ。', lat: 35.1618, lng: 136.9112, isPublic: true, createdAt: ago(170), status: 'closed' },

  // ---- 井戸水 ----
  { id: 'p19', type: '井戸水', brand: '', name: '那古野神社の井戸', area: '中区丸の内2丁目', body: '使わせてもらえます。生活用水に。飲む場合は煮沸を。', lat: 35.1769, lng: 136.8975, isPublic: true, createdAt: ago(85), status: 'ok' },
  { id: 'p20', type: '井戸水', brand: '', name: '個人宅の井戸', area: '千種区今池（非公開）', body: '洗濯・トイレ用に分けます。声をかけてください。', lat: 35.1712, lng: 136.9312, isPublic: false, createdAt: ago(200), status: 'ok' },

  // ---- 給水 ----
  { id: 'p21', type: '給水', brand: '給水車', name: '名城公園 北園', area: '北区名城1丁目', body: '17時まで。容器持参。列は30分ほど。', lat: 35.1872, lng: 136.9013, isPublic: true, createdAt: ago(15), status: 'limited', confirmCount: 5, lastConfirmedAt: ago(9), comments: [{ id: 'c2', text: '列は今20分くらいになってました', createdAt: ago(5) }] },
  { id: 'p22', type: '給水', brand: '', name: '中村公園 北口', area: '中村区中村町', body: '給水はじまりました。一人10Lまで、夕方まで。', lat: 35.1729, lng: 136.8566, isPublic: true, createdAt: ago(33), status: 'limited' },

  // ---- 物資配布 ----
  { id: 'p23', type: '物資配布', brand: '', name: '中区役所 ロビー', area: '中区栄4丁目', body: '毛布・カイロ配布。一家族2枚まで、夕方まで。', lat: 35.1655, lng: 136.9096, isPublic: true, createdAt: ago(28), status: 'limited' },
  { id: 'p24', type: '物資配布', brand: '', name: '個人宅（おむつ）', area: '東区東桜（非公開）', body: 'おむつMサイズ未開封1パック譲ります。夕方まで在宅です。', lat: 35.1738, lng: 136.9138, isPublic: false, createdAt: ago(245), status: 'ok' },

  // ---- トイレ ----
  { id: 'p25', type: 'トイレ', brand: 'オアシス21', name: '地下トイレ', area: '東区東桜1丁目', body: '施設内トイレ開放中。紙もあります。', lat: 35.1716, lng: 136.9087, isPublic: true, createdAt: ago(8), status: 'ok', confirmCount: 3, lastConfirmedAt: ago(12) },
  { id: 'p26', type: 'トイレ', brand: '', name: '個人宅トイレ', area: '昭和区御器所（非公開）', body: '子ども・高齢者優先で貸します。声をかけてください。夜間は不可。', lat: 35.1489, lng: 136.9248, isPublic: false, createdAt: ago(140), status: 'ok' },

  // ---- 宿泊施設 ----
  { id: 'p27', type: '宿泊施設', brand: '名古屋東急ホテル', name: '栄', area: '中区栄4丁目', body: 'ロビー開放しています。充電・休憩OK。宿泊は満室。', lat: 35.1662, lng: 136.9103, isPublic: true, createdAt: ago(90), status: 'limited' },
  { id: 'p28', type: '宿泊施設', brand: '', name: '個人宅の空き部屋', area: '中村区名駅南（非公開）', body: '女性・子連れ優先で1組だけ。連絡をくれた方に場所を伝えます。', lat: 35.1648, lng: 136.8832, isPublic: false, createdAt: ago(115), status: 'ok', reportCount: 3 },

  // ---- 避難所 ----
  { id: 'p29', type: '避難所', brand: '', name: '栄小学校 体育館', area: '中区栄2丁目', body: '避難所開設されてます。毛布あり。ペット同伴は入口で相談。', lat: 35.1673, lng: 136.9012, isPublic: true, createdAt: ago(35), status: 'ok', confirmCount: 2, lastConfirmedAt: ago(25) },
  { id: 'p30', type: '避難所', brand: '', name: '千種中学校', area: '千種区今池南', body: 'もう満員で入れないようです。受付で近隣の避難所を案内されました。', lat: 35.1664, lng: 136.9325, isPublic: true, createdAt: ago(58), status: 'closed', changeCount: 1, lastChangedAt: ago(45), comments: [{ id: 'c3', text: '東山小はまだ空きがあるそうです', createdAt: ago(40) }] },

  // ---- 危険地帯（近づかない方がよい場所。status は 制限あり=注意 / 休止・閉鎖=通行止め として使う）----
  { id: 'p31', type: '危険地帯', brand: '', name: '桜通大津交差点', area: '中区錦3丁目', body: '信号が消えていて車が止まりません。歩行者は迂回してください。', lat: 35.1712, lng: 136.9068, isPublic: true, createdAt: ago(42), status: 'closed', subtype: '事故・規制', confirmCount: 3, lastConfirmedAt: ago(20) },
  { id: 'p32', type: '危険地帯', brand: '', name: '大須商店街 仁王門通', area: '中区大須3丁目', body: 'ガラスの破片が散乱。夜は見えないので注意。', lat: 35.1592, lng: 136.9048, isPublic: true, createdAt: ago(70), status: 'limited', subtype: '倒壊' },

  // ---- ライフライン ----
  { id: 'p33', type: 'ライフライン', subtype: '停電', brand: '', name: '覚王山の一帯', area: '千種区覚王山通', body: '朝から停電しています。信号も一部消えています。', lat: 35.1706, lng: 136.9487, isPublic: true, createdAt: ago(26), status: 'closed' },
  { id: 'p34', type: 'ライフライン', subtype: '断水', brand: '', name: '大曽根の一帯', area: '北区大曽根', body: '水が出ません。給水車の情報があれば教えてください。', lat: 35.1916, lng: 136.9363, isPublic: true, createdAt: ago(48), status: 'limited' },

  // ---- 確認待ちの事件（ほかの住民の投稿。記者・デスクにだけ見える）----
  { id: 'p35', type: '危険地帯', subtype: '事件', reviewState: 'pending', brand: '', name: '金山駅 北口', area: '中区金山1丁目', body: '警察が北口を規制していて通れません。理由は分かりません。', lat: 35.1441, lng: 136.9007, isPublic: true, createdAt: ago(12), status: 'closed' },
]
