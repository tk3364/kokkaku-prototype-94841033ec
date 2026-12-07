// 非常時モード・想定区域の地図・道路の案内で使う定数

// 想定区域の地図（国土地理院「ハザードマップポータルサイト」の重ねるタイル）
// 出典表示が必要。ズーム2〜17まで配信されている
const GSI = 'https://disaportaldata.gsi.go.jp/raster'
export const HAZARD_LAYERS = [
  {
    key: 'flood',
    emoji: '🏞️',
    label: '洪水',
    note: '浸水の深さ（想定最大規模）',
    urls: [`${GSI}/01_flood_l2_shinsuishin_data/{z}/{x}/{y}.png`],
  },
  {
    key: 'tsunami',
    emoji: '🌊',
    label: '津波',
    note: '浸水の深さ',
    urls: [`${GSI}/04_tsunami_newlegend_data/{z}/{x}/{y}.png`],
  },
  {
    key: 'hightide',
    emoji: '🌀',
    label: '高潮',
    note: '浸水の深さ（想定最大規模）',
    urls: [`${GSI}/03_hightide_l2_shinsuishin_data/{z}/{x}/{y}.png`],
  },
  {
    key: 'dosha',
    emoji: '⛰️',
    label: '土砂災害',
    note: '土石流・急傾斜地・地すべりの警戒区域',
    urls: [
      `${GSI}/05_dosekiryukeikaikuiki/{z}/{x}/{y}.png`,
      `${GSI}/05_kyukeishakeikaikuiki/{z}/{x}/{y}.png`,
      `${GSI}/05_jisuberikeikaikuiki/{z}/{x}/{y}.png`,
    ],
  },
]

export const HAZARD_ATTRIBUTION =
  '出典：<a href="https://disaportal.gsi.go.jp/" target="_blank" rel="noopener">ハザードマップポータルサイト</a>'

// 非常時モードの災害の種類
export const EMERGENCY_HAZARDS = ['地震', '大雨', '洪水', '土砂災害', '高潮', '津波', '台風', '大雪', 'その他']

// 気象庁の新しい防災気象情報（2026年5月29日から）でレベルが付く災害
export const LEVELED_HAZARDS = ['大雨', '洪水', '土砂災害', '高潮']

// レベルと名称。色は意味の補助（必ず数字と名称を一緒に出す）
// 気象庁の色（黄・赤・紫・黒）にパレットの色を当てる。文字は 4.5:1 以上で読める組み合わせ
export const LEVELS = {
  2: { name: '注意報', bg: '#E9C46A', fg: '#2B2F36' },
  3: { name: '警報', bg: '#9E2A35', fg: '#FFFFFF' },
  4: { name: '危険警報', bg: '#7B6AA3', fg: '#FFFFFF' },
  5: { name: '特別警報', bg: '#0B0D11', fg: '#FFFFFF' },
}

// 名称の頭につく言葉（例：レベル4 大雨危険警報、レベル4 氾濫危険警報）
const LEVEL_PREFIX = { 大雨: '大雨', 洪水: '氾濫', 土砂災害: '土砂災害', 高潮: '高潮' }

export function levelLabel(level, hazard) {
  if (!LEVELS[level]) return ''
  return `レベル${level} ${LEVEL_PREFIX[hazard] || ''}${LEVELS[level].name}`
}

// 非常時に、災害の種類から最初に重ねる想定区域
export const HAZARD_TO_LAYER = {
  大雨: 'flood',
  洪水: 'flood',
  台風: 'flood',
  土砂災害: 'dosha',
  高潮: 'hightide',
  津波: 'tsunami',
}

// 道路の案内（外部サイトへのリンクだけ。こちらでは通れる・通れないを判断しない）
export const ROAD_LINKS = [
  {
    key: 'toyota',
    emoji: '🚗',
    label: '通れた道マップ（トヨタ）',
    note: '車が実際に走った道の記録。災害時に公開されます',
    url: 'https://www.toyota.co.jp/jpn/auto/passable_route/map/',
  },
  {
    key: 'jartic',
    emoji: '🚦',
    label: '道路交通情報（JARTIC）',
    note: '通行止め・規制・渋滞の情報',
    url: 'https://www.jartic.or.jp/',
  },
]

export const NORMAL_STATE = {
  mode: 'normal',
  source: 'manual',
  hazard: '',
  level: null,
  title: '',
  message: '',
  incidentId: null,
  updatedAt: null,
}

// ───────── 公式の発表の欄（気象庁＋市町村の避難情報） ─────────
// 画面に出すのは、レベル3以上・震度4以上（6時間以内）・津波注意報以上・南海トラフ臨時情報・避難情報
const SIX_HOURS = 6 * 60 * 60 * 1000

export function isShownOfficial(a, now = Date.now()) {
  if (!a.active) return false
  if (a.category === 'weather' || a.category === 'river') return a.level >= 3
  if (a.category === 'quake') return a.level >= 4 && now - a.reportTime < SIX_HOURS
  return a.level >= 3 // 津波・南海トラフ
}

// 並べる順の強さ（地震・津波・南海トラフは同じ物差しに直す）
export function officialRank(a) {
  if (a.category === 'quake') return a.level >= 7 ? 5 : a.level >= 5 ? 4 : 3
  return a.level
}

// 「レベル4大雨危険警報」→「レベル4 大雨危険警報」
export function officialLabel(a) {
  return a.label.replace(/^(レベル\d)/, '$1 ')
}

// 発表の色。警戒レベルは気象庁の色、地震・津波は濃い赤
export function officialColor(a) {
  if (['weather', 'river', 'evac'].includes(a.category) && LEVELS[a.level]) return LEVELS[a.level]
  return { bg: '#9E2A35', fg: '#FFFFFF' }
}

export function officialWhere(a) {
  const area = a.areas.length > 1 ? `${a.areas[0]}ほか` : a.areas[0] || ''
  // 避難情報は「市町村 地区」、気象庁は「県 市町村」
  return [a.category === 'evac' ? a.sourceName : a.prefName, area].filter(Boolean).join(' ')
}

// 発表した機関
export function officialSource(a) {
  return a.category === 'evac' ? a.sourceName : '気象庁'
}

// 市町村の避難情報（警戒レベルと同じ数字・色）。デスクが市町村の発表を確かめて手で載せる
export const EVAC_PREFS = ['愛知県', '岐阜県', '三重県']
export const EVAC_LEVELS = { 3: '高齢者等避難', 4: '避難指示', 5: '緊急安全確保' }

export const JMA_WARNING_URL = 'https://www.jma.go.jp/bosai/warning/'
