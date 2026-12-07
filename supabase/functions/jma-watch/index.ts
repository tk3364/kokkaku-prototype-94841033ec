// 気象庁の防災情報XMLを1分ごとに見て、対象の県の発表を official_alerts に入れる。
// 非常時モードに入るかどうかの判断はデータベース側（jma_evaluate）で行う。
//
// Supabase の Edge Functions に「jma-watch」という名前で置く（管理画面のエディタに貼り付けて Deploy）。
// 呼び出しは pg_cron から（004 の SQL で予約）。合言葉（x-watch-secret）が合わないと何もしない。
//
// 気象庁のデータは「公共データ利用規約」に従って使う。出典：気象庁ホームページ

// ───────── 対象地域 ─────────
// 府県予報区のコード → 名前と、地震情報の都道府県コード
export const PREFS: Record<string, { name: string; quake: string }> = {
  '230000': { name: '愛知県', quake: '23' },
  '210000': { name: '岐阜県', quake: '21' },
  '240000': { name: '三重県', quake: '24' },
}
// 津波予報区（名前で判定する）
export const TSUNAMI_AREAS = ['愛知県外海', '伊勢・三河湾', '三重県南部']

// 気象警報（新しい体系の電文）の種類
const WEATHER_TYPES: Record<string, string> = { VPWW55: '大雨', VPWW56: '土砂災害', VPWW57: '高潮' }

const FEED = 'https://www.data.jma.go.jp/developer/xml/feed/'
// 高頻度フィードは直近10分ほど。しばらく止まっていたときは長期フィード（約7日分）で取り戻す
const FEEDS_SHORT = ['extra.xml', 'eqvol.xml']
const FEEDS_LONG = ['extra_l.xml', 'eqvol_l.xml']

// ───────── 小さなXMLの読み取り（気象庁の電文は形が決まっているので正規表現で足りる） ─────────
function blocks(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g')
  const out: string[] = []
  let m
  while ((m = re.exec(xml))) out.push(m[1])
  return out
}
function first(xml: string, tag: string): string {
  return blocks(xml, tag)[0]?.trim() ?? ''
}
// type="..." 属性付きのブロック
function typed(xml: string, tag: string, type: string): string[] {
  const re = new RegExp(`<${tag}\\s+type="${type.replace(/[()（）]/g, '\\$&')}"[^>]*>([\\s\\S]*?)</${tag}>`, 'g')
  const out: string[] = []
  let m
  while ((m = re.exec(xml))) out.push(m[1])
  return out
}
function decode(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
}

// 全角の数字を半角に
function hankaku(s: string): string {
  return s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
}

// 「レベル４大雨危険警報」→ 4。解除・発表なしは 0
export function levelOf(name: string, status = ''): number {
  if (!name || name.includes('解除') || status.includes('なし') || status.includes('解除')) return 0
  const m = hankaku(name).match(/レベル([2-5])/)
  return m ? Number(m[1]) : 0
}

// ───────── フィード ─────────
export type Entry = { id: string; title: string; updated: string; url: string; author: string }

export function parseFeed(xml: string): Entry[] {
  return blocks(xml, 'entry').map((e) => ({
    id: first(e, 'id'),
    title: decode(first(e, 'title')),
    updated: first(e, 'updated'),
    url: (e.match(/<link[^>]*href="([^"]+)"/) || [])[1] || '',
    author: decode(first(first(e, 'author'), 'name')),
  }))
}

// ファイル名から電文の種類と発表官署のコード（例：VPWW55, 230000）
export function codeOf(url: string): { code: string; office: string } {
  const m = url.match(/_([A-Z]{4}\d{2})_(\d{6})\.xml$/)
  return m ? { code: m[1], office: m[2] } : { code: '', office: '' }
}

// どの電文を取りにいくか
export function isRelevant(e: Entry): boolean {
  const { code, office } = codeOf(e.url)
  if (WEATHER_TYPES[code]) return Boolean(PREFS[office]) // 対象の県の大雨・土砂災害・高潮
  if (code.startsWith('VXKO')) return Boolean(PREFS[office]) // 指定河川洪水予報（対象の県の気象台）
  if (code === 'VXSE51' || code === 'VXSE53') return true // 震度速報・震源震度情報（全国から対象の県を探す）
  if (code.startsWith('VTSE')) return true // 津波警報・注意報・予報
  if (e.title.includes('南海トラフ')) return true // 南海トラフ地震臨時情報
  return false
}

// 同じ「状態」を表す電文は最新だけ読めばよい（気象警報は毎回その時点の全体を載せている）
export function stateKey(e: Entry): string {
  const { code, office } = codeOf(e.url)
  if (WEATHER_TYPES[code]) return `${code}:${office}`
  if (code.startsWith('VTSE')) return 'tsunami'
  if (e.title.includes('南海トラフ')) return 'nankai'
  return e.url // 河川・地震は1件ずつ
}

// ───────── 電文の読み取り ─────────
export type Alert = {
  key: string
  category: 'weather' | 'river' | 'quake' | 'tsunami' | 'nankai'
  hazard: string
  pref_code: string | null
  pref_name: string | null
  level: number // 警戒レベル 0〜5（地震は震度の段階 1〜9、津波は 3=注意報 4=警報 5=大津波警報）
  label: string
  areas: string[]
  headline: string
  active: boolean
  report_time: string
  url: string
}

function headOf(xml: string) {
  const head = first(xml, 'Head')
  return {
    title: decode(first(head, 'Title')),
    reportTime: first(head, 'ReportDateTime'),
    infoType: first(head, 'InfoType'),
    eventId: first(head, 'EventID'),
    headline: decode(first(first(head, 'Headline'), 'Text')),
    head,
  }
}

// 大雨・土砂災害・高潮（VPWW55〜57）。市町村ごとの段階のうち、いちばん高いものを県の状態にする
export function parseWeather(xml: string, url: string): Alert | null {
  const { code, office } = codeOf(url)
  const hazard = WEATHER_TYPES[code]
  const pref = PREFS[office]
  if (!hazard || !pref) return null
  const h = headOf(xml)
  if (h.infoType === '取消') return null
  const body = first(xml, 'Body')
  const items = typed(body, 'Warning', '気象警報・注意報（市町村等）').flatMap((w) => blocks(w, 'Item'))
  let max = 0
  let label = ''
  const byLevel: Record<number, string[]> = {}
  for (const it of items) {
    const area = decode(first(first(it, 'Area'), 'Name'))
    for (const k of blocks(it, 'Kind')) {
      const name = decode(first(k, 'Name'))
      const lv = levelOf(name, first(k, 'Status'))
      if (lv >= 2) (byLevel[lv] ||= []).push(area)
      if (lv > max) {
        max = lv
        label = hankaku(name)
      }
    }
  }
  return {
    key: `weather:${office}:${hazard}`,
    category: 'weather',
    hazard,
    pref_code: office,
    pref_name: pref.name,
    level: max,
    label,
    areas: max ? byLevel[max] : [],
    headline: h.headline,
    active: max >= 2,
    report_time: h.reportTime,
    url,
  }
}

// 指定河川洪水予報（VXKO）。川ごとに1件
export function parseRiver(xml: string, url: string): Alert | null {
  const { office } = codeOf(url)
  const h = headOf(xml)
  if (h.infoType === '取消') return null
  const infos = (type: string) => typed(h.head, 'Information', type)
  const river = infos('指定河川洪水予報（河川）')[0] || infos('指定河川洪水予報（予報区域）')[0] || ''
  const riverName = decode(first(first(river, 'Area'), 'Name'))
  const riverCode = first(first(river, 'Area'), 'Code')
  const prefInfo = infos('指定河川洪水予報（府県予報区等）')[0] || ''
  const prefCode = first(first(prefInfo, 'Area'), 'Code') || office
  const pref = PREFS[prefCode] || PREFS[office]
  if (!pref || !riverCode) return null
  const kindName = decode(first(first(river, 'Kind'), 'Name'))
  const lv = levelOf(kindName)
  return {
    key: `river:${riverCode}`,
    category: 'river',
    hazard: '洪水',
    pref_code: PREFS[prefCode] ? prefCode : office,
    pref_name: pref.name,
    level: lv,
    label: lv ? `${riverName}${hankaku(kindName)}` : '',
    areas: [riverName],
    headline: h.headline,
    active: lv >= 2,
    report_time: h.reportTime,
    url,
  }
}

// 震度の文字 → 段階（5弱=5, 5強=6, 6弱=7, 6強=8, 7=9）
const INT_RANK: Record<string, number> = { '1': 1, '2': 2, '3': 3, '4': 4, '5-': 5, '5+': 6, '6-': 7, '6+': 8, '7': 9 }
const INT_LABEL: Record<string, string> = { '5-': '5弱', '5+': '5強', '6-': '6弱', '6+': '6強' }

// 震度速報・震源震度情報（VXSE51/53）。対象の県ごとに1件
export function parseQuake(xml: string, url: string): Alert[] {
  const h = headOf(xml)
  if (h.infoType === '取消') return []
  const body = first(xml, 'Body')
  const epicenter = decode(first(first(first(body, 'Hypocenter'), 'Area'), 'Name'))
  const out: Alert[] = []
  for (const p of blocks(body, 'Pref')) {
    const qcode = first(p, 'Code')
    const prefCode = Object.keys(PREFS).find((k) => PREFS[k].quake === qcode)
    if (!prefCode) continue
    const maxInt = first(p, 'MaxInt')
    const rank = INT_RANK[maxInt] || 0
    if (!rank) continue
    const areas = blocks(p, 'Area')
      .filter((a) => first(a, 'MaxInt') === maxInt)
      .map((a) => decode(first(a, 'Name')))
    out.push({
      key: `quake:${h.eventId}:${prefCode}`,
      category: 'quake',
      hazard: '地震',
      pref_code: prefCode,
      pref_name: PREFS[prefCode].name,
      level: rank,
      label: `震度${INT_LABEL[maxInt] || maxInt}`,
      areas,
      headline: epicenter ? `震源：${epicenter}。${h.headline}` : h.headline,
      active: true,
      report_time: h.reportTime,
      url,
    })
  }
  return out
}

// 津波（VTSE41 など）。対象の予報区のうち、いちばん重いもの
export function parseTsunami(xml: string, url: string): Alert | null {
  const h = headOf(xml)
  if (h.infoType === '取消') return null
  const body = first(xml, 'Body')
  const forecast = first(first(body, 'Tsunami'), 'Forecast')
  let max = 0
  let label = ''
  const areas: string[] = []
  for (const it of blocks(forecast, 'Item')) {
    const area = decode(first(first(it, 'Area'), 'Name'))
    if (!TSUNAMI_AREAS.includes(area)) continue
    const name = decode(first(first(first(it, 'Category'), 'Kind'), 'Name'))
    const lv = name.includes('解除')
      ? 0
      : name.includes('大津波警報')
        ? 5
        : name.includes('津波警報')
          ? 4
          : name.includes('津波注意報')
            ? 3
            : 0
    if (lv > max) {
      max = lv
      label = name
      areas.length = 0
    }
    if (lv && lv === max) areas.push(area)
  }
  return {
    key: 'tsunami',
    category: 'tsunami',
    hazard: '津波',
    pref_code: null,
    pref_name: null,
    level: max,
    label,
    areas,
    headline: h.headline,
    active: max >= 3,
    report_time: h.reportTime,
    url,
  }
}

// 南海トラフ地震臨時情報。「巨大地震警戒」のときだけ非常時のきっかけにする
export function parseNankai(xml: string, url: string): Alert | null {
  const h = headOf(xml)
  if (h.infoType === '取消') return null
  const giant = h.title.includes('巨大地震警戒')
  const caution = h.title.includes('巨大地震注意')
  return {
    key: 'nankai',
    category: 'nankai',
    hazard: '地震',
    pref_code: null,
    pref_name: null,
    level: giant ? 5 : caution ? 3 : 0,
    label: h.title,
    areas: [],
    headline: h.headline,
    active: giant || caution,
    report_time: h.reportTime,
    url,
  }
}

export function parseMessage(e: Entry, xml: string): Alert[] {
  const { code } = codeOf(e.url)
  if (WEATHER_TYPES[code]) return [parseWeather(xml, e.url)].filter(Boolean) as Alert[]
  if (code.startsWith('VXKO')) return [parseRiver(xml, e.url)].filter(Boolean) as Alert[]
  if (code === 'VXSE51' || code === 'VXSE53') return parseQuake(xml, e.url)
  if (code.startsWith('VTSE')) return [parseTsunami(xml, e.url)].filter(Boolean) as Alert[]
  if (e.title.includes('南海トラフ')) return [parseNankai(xml, e.url)].filter(Boolean) as Alert[]
  return []
}

// フィードの中から、まだ読んでいない電文を選ぶ（同じ状態は最新だけ）
export function pickEntries(entries: Entry[], seen: Set<string>): Entry[] {
  const latest = new Map<string, Entry>()
  for (const e of entries) {
    if (!isRelevant(e) || seen.has(e.url)) continue
    const k = stateKey(e)
    const cur = latest.get(k)
    if (!cur || e.updated > cur.updated || (e.updated === cur.updated && e.url > cur.url)) latest.set(k, e)
  }
  return [...latest.values()].sort((a, b) => (a.updated < b.updated ? -1 : 1))
}

// ───────── データベース（PostgREST を直接呼ぶ） ─────────
type Env = { url: string; key: string }

async function rest(env: Env, path: string, init: RequestInit = {}) {
  const res = await fetch(`${env.url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: env.key,
      // 新しい鍵（sb_secret_…）は apikey だけで送る。古い鍵（JWT）は Authorization にも入れる
      ...(env.key.startsWith('sb_') ? {} : { Authorization: `Bearer ${env.key}` }),
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  })
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
  const text = await res.text()
  return text ? JSON.parse(text) : null
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': 'gokinjo-board/1.0' } })
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return await res.text()
}

export async function run(env: Env, secret: string | null) {
  const [cfg] = await rest(env, 'watch_config?id=eq.1&select=secret,last_run')
  if (!cfg || !secret || secret !== cfg.secret) return { status: 403, body: 'forbidden' }

  const stale = !cfg.last_run || Date.now() - Date.parse(cfg.last_run) > 8 * 60 * 1000
  const feeds = stale ? FEEDS_LONG : FEEDS_SHORT
  let entries: Entry[] = []
  for (const f of feeds) entries = entries.concat(parseFeed(await fetchText(FEED + f)))

  const relevant = entries.filter(isRelevant)
  const seen = new Set<string>()
  // 読んだかどうかを、まとめて問い合わせる
  for (let i = 0; i < relevant.length; i += 80) {
    const urls = relevant.slice(i, i + 80).map((e) => `"${e.url}"`).join(',')
    const rows = await rest(env, `jma_seen?select=url&url=in.(${encodeURIComponent(urls)})`)
    for (const r of rows || []) seen.add(r.url)
  }

  const todo = pickEntries(entries, seen)
  const alerts: Alert[] = []
  const errors: string[] = []
  for (const e of todo) {
    try {
      alerts.push(...parseMessage(e, await fetchText(e.url)))
    } catch (err) {
      errors.push(String(err))
    }
  }
  if (alerts.length) await rest(env, 'rpc/jma_upsert_alerts', { method: 'POST', body: JSON.stringify({ p_alerts: alerts }) })
  // 状態を表す電文は、最新を読めば古いものは読まなくてよいので、選ばなかった分も「読んだ」にする
  const done = relevant.filter((e) => !seen.has(e.url)).map((e) => ({ url: e.url }))
  if (done.length) {
    await rest(env, 'jma_seen', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates' },
      body: JSON.stringify(done),
    })
  }
  const evaluated = await rest(env, 'rpc/jma_evaluate', { method: 'POST', body: '{}' })
  await rest(env, 'watch_config?id=eq.1', {
    method: 'PATCH',
    body: JSON.stringify({
      last_run: new Date().toISOString(),
      last_count: alerts.length,
      last_error: errors.join('\n').slice(0, 2000) || null,
    }),
  })
  return { status: 200, body: JSON.stringify({ feeds, read: todo.length, alerts: alerts.length, evaluated, errors }) }
}

// 管理者用の鍵。新しい鍵（SUPABASE_SECRET_KEYS の default）を優先し、なければ古い service_role の鍵を使う
function adminKey(get: (k: string) => string | undefined): string {
  try {
    const keys = JSON.parse(get('SUPABASE_SECRET_KEYS') || '{}')
    if (keys.default) return keys.default
  } catch {
    // 読めなければ古い鍵へ
  }
  return get('SUPABASE_SERVICE_ROLE_KEY') || ''
}

// Supabase の Edge Functions（Deno）で動かすときの入口
// 画面に最初から入っているお手本（withSupabase を使うもの）は、全部消してからこのファイルを貼る
const D = (globalThis as any).Deno
if (D?.serve) {
  D.serve(async (req: Request) => {
    try {
      const env = { url: D.env.get('SUPABASE_URL'), key: adminKey((k) => D.env.get(k)) }
      const r = await run(env, req.headers.get('x-watch-secret'))
      return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json' } })
    } catch (err) {
      return new Response(JSON.stringify({ error: String(err) }), { status: 500 })
    }
  })
}
