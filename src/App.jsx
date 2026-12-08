import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  MapContainer,
  TileLayer,
  Marker,
  Tooltip,
  ZoomControl,
  ScaleControl,
  useMap,
  useMapEvents,
} from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import './App.css'
import {
  initialPosts,
  TYPE_ORDER,
  TYPE_EMOJI,
  TYPE_COLORS,
  TYPE_EDGES,
  STATUS_META,
  SUBTYPES,
  REVIEWED_SUBTYPES,
  subtypeEmoji,
  statusLabel,
} from './data.js'
import * as db from './db.js'
import {
  HAZARD_LAYERS,
  HAZARD_ATTRIBUTION,
  EMERGENCY_HAZARDS,
  LEVELED_HAZARDS,
  LEVELS,
  levelLabel,
  HAZARD_TO_LAYER,
  ROAD_LINKS,
  NORMAL_STATE,
  isShownOfficial,
  officialRank,
  officialLabel,
  officialColor,
  officialWhere,
  officialSource,
  EVAC_PREFS,
  EVAC_LEVELS,
  JMA_WARNING_URL,
} from './emergency.js'

const CENTER = [35.1676, 136.9066] // 名古屋市中心部（栄・伏見あたり）

// 現在地ボタンで寄せる倍率。縮尺バーが 50m を示す近さ
const MY_POS_ZOOM = 18

// 同一の投稿の同一項目（状態変更・継続中・変化あり・削除依頼）は5分に1回まで（この端末内での制限）
const ACTION_COOLDOWN_MS = 5 * 60 * 1000

// 更新のあったカードを光らせておく時間
const UPDATE_FLASH_MS = 8000

function timeLabel(t) {
  const min = Math.floor(Math.max(0, Date.now() - t) / 60000)
  if (min < 1) return 'たった今'
  if (min < 60) return `${min}分前`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h}時間前`
  return `${Math.floor(h / 24)}日前`
}

function pinIcon(post, selected, updated) {
  const danger = post.type === DANGER
  // 危険地帯の「休止・閉鎖」は通行止めの意味なので、薄くせずに目立たせたままにする
  const closed = post.status === 'closed' && !danger
  const size = danger ? 50 : 40
  const cls = `pin${danger ? ' pin-danger' : ''}${selected ? ' pin-selected' : ''}${
    closed ? ' pin-closed' : ''
  }${updated ? ' pin-updated' : ''}`
  return L.divIcon({
    className: 'pin-wrap',
    html: `<div class="${cls}" style="background:${iconFill(post.type)};border-color:${danger ? iconEdge(post.type) : iconFill(post.type)}"><span class="pin-emoji" role="img" aria-label="${post.subtype ? `${post.type}・${post.subtype}` : post.type}">${iconEmoji(post)}</span></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  })
}

const draftIcon = () =>
  L.divIcon({
    className: 'pin-wrap',
    html: '<div class="pin pin-draft">＋</div>',
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  })

// 現在地マーカー（投稿ピンと区別できる青い点）
const myPosIcon = () =>
  L.divIcon({
    className: 'pin-wrap',
    html: '<div class="my-dot" role="img" aria-label="現在地"></div>',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  })

// 2点間のおおよその距離（m）。近い順の並び替えに使う
function distanceMeters(a, b) {
  const R = 6371000
  const toRad = (d) => (d * Math.PI) / 180
  const dLat = toRad(b[0] - a[0])
  const dLng = toRad(b[1] - a[1])
  const lat1 = toRad(a[0])
  const lat2 = toRad(b[0])
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

function distanceLabel(m) {
  if (m < 1000) return `${Math.round(m / 10) * 10}m`
  return `${(m / 1000).toFixed(1)}km`
}

// 並び替えの選択肢
const SORT_OPTIONS = [
  { value: 'new', label: '新しい順' },
  { value: 'near', label: '近い順（現在地）' },
  { value: 'status', label: '使える順（営業中→制限→休止）' },
  { value: 'confirm', label: '継続中の報告が多い順' },
  { value: 'active', label: '書き込みが多い順' },
  { value: 'type', label: 'ジャンル順' },
]

// お試しモードの気象庁の発表（見本）
const DEMO_OFFICIAL = [
  {
    key: 'weather:230000:大雨',
    category: 'weather',
    hazard: '大雨',
    prefName: '愛知県',
    level: 3,
    label: 'レベル3大雨警報',
    areas: ['名古屋市', '一宮市'],
    headline: '低い土地の浸水や河川の増水に警戒してください。',
    active: true,
    reportTime: Date.now() - 25 * 60 * 1000,
  },
]

// お試し：最大警戒の見本（URL に ?demo=max を付けると、この状態で開く）
const IS_MAX_DEMO =
  !db.isLive && new URLSearchParams(window.location.search).get('demo') === 'max'

function maxDemo() {
  const now = Date.now()
  const incId = 'i-maxdemo'
  const officials = [
    {
      key: 'weather:230000:大雨',
      category: 'weather',
      hazard: '大雨',
      prefName: '愛知県',
      level: 5,
      label: 'レベル5大雨特別警報',
      areas: ['名古屋市', '豊田市', '岡崎市'],
      headline: '数十年に一度の大雨です。命を守るために最善を尽くしてください。',
      active: true,
      reportTime: now - 12 * 60 * 1000,
    },
    {
      key: 'evac:230000:名古屋市',
      category: 'evac',
      hazard: '避難',
      prefName: '愛知県',
      level: 5,
      label: 'レベル5緊急安全確保',
      areas: ['北区', '西区', '中村区'],
      headline: '',
      active: true,
      reportTime: now - 8 * 60 * 1000,
      url: '',
      sourceName: '名古屋市',
    },
    {
      key: 'river:shonai',
      category: 'river',
      hazard: '洪水',
      prefName: '愛知県',
      level: 4,
      label: 'レベル4氾濫危険警報',
      areas: ['庄内川'],
      headline: '庄内川で氾濫のおそれがあります。',
      active: true,
      reportTime: now - 20 * 60 * 1000,
    },
    {
      key: 'weather:230000:土砂災害',
      category: 'weather',
      hazard: '土砂災害',
      prefName: '愛知県',
      level: 4,
      label: 'レベル4土砂災害危険警報',
      areas: ['豊田市', '瀬戸市'],
      headline: '土砂災害に厳重に警戒してください。',
      active: true,
      reportTime: now - 35 * 60 * 1000,
    },
  ]
  return {
    officials,
    incidents: [
      { id: incId, name: '大雨（愛知県）', hazard: '大雨', area: '愛知県', status: 'active', startedAt: now - 40 * 60 * 1000 },
    ],
    emergency: {
      mode: 'emergency',
      source: 'auto',
      hazard: '大雨',
      level: 5,
      title: '気象庁の発表（愛知県 名古屋市ほか）',
      message: officials[0].headline,
      incidentId: incId,
      updatedAt: now - 12 * 60 * 1000,
    },
  }
}
const MAX_DEMO = IS_MAX_DEMO ? maxDemo() : null

// 非常時だけ出す並び（危険地帯→ライフライン→そのほかは使える順）
const EMERGENCY_SORT = { value: 'emergency', label: '非常時の順（危険→ライフライン→使える順）' }

const STATUS_RANK = { ok: 0, limited: 1, closed: 2 }

// アイコンとピンの塗りは系統の色。危険地帯は赤でいちばん目立たせる
const DANGER = '危険地帯'

function iconFill(type) {
  return TYPE_COLORS[type] || '#6C7A80'
}

// 絵文字：危険地帯とライフラインは種類の絵文字、それ以外はジャンルの絵文字
function iconEmoji(post) {
  return subtypeEmoji(post.type, post.subtype) || TYPE_EMOJI[post.type] || '📍'
}

function iconEdge(type) {
  return TYPE_EDGES[type] || '#2B2F36'
}

// 最終更新＝いちばん新しい書き込みの時刻（書き込みが無ければ投稿時刻）
function lastActivityAt(p) {
  const cs = p.comments || []
  return cs.length ? cs[cs.length - 1].createdAt : p.createdAt
}

// 一覧内で該当カードが見える位置まで、なめらかにスクロールする
// （scroll-behavior / scrollIntoView / rAF の smooth が効かない環境でも動くようタイマー実装）
function scrollCardIntoView(container, card) {
  const c = container.getBoundingClientRect()
  const t = card.getBoundingClientRect()
  let delta = 0
  if (t.top < c.top) delta = t.top - c.top - 10
  else if (t.bottom > c.bottom) delta = t.bottom - c.bottom + 10
  if (!delta) return
  const start = container.scrollTop
  const t0 = performance.now()
  const duration = 300
  const timer = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / duration)
    container.scrollTop = start + delta * (1 - Math.pow(1 - k, 3))
    if (k >= 1) clearInterval(timer)
  }, 16)
}

// 選択された一件（公開のみ）へ地図を移動する
function FlyToSelected({ post }) {
  const map = useMap()
  const postId = post?.id
  useEffect(() => {
    if (!post || !post.isPublic) return
    try {
      const size = map.getSize()
      // 狭い画面で一覧タブ表示中は地図が display:none（サイズ0）。
      // そのまま flyTo すると Leaflet が内部エラーを投げてアプリごと落ちるため動かさない
      // （地図タブへ切り替えた時に App 側の effect が位置を合わせる）。
      if (size.x === 0 || size.y === 0) return
      map.flyTo([post.lat, post.lng], Math.max(map.getZoom(), 15), { duration: 0.6 })
    } catch {
      // 描画途中の Leaflet 内部エラーは無視（骨格検証には影響しない）
    }
    // 確認ボタンで同じ一件のオブジェクトが差し替わっても再度飛ばないよう id だけ見る
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId, map])
  return null
}

// 投稿フォームが開いている間だけ、地図クリックで位置を採取する
function MapClickPicker({ enabled, onPick }) {
  useMapEvents({
    click(e) {
      if (enabled) onPick([e.latlng.lat, e.latlng.lng])
    },
  })
  return null
}

export default function App({ session }) {
  // 本番は空から始めて DB を読む。お試しモードはダミーをそのまま使う
  const [posts, setPosts] = useState(db.isLive ? [] : initialPosts)
  const [loading, setLoading] = useState(db.isLive)
  const [netError, setNetError] = useState('')
  // 役割。お試しモードでは「住民として見る／記者・デスクとして見る」を切り替えられる
  const [role, setRole] = useState('member')
  const isStaff = ['reporter', 'desk', 'admin'].includes(role)
  const isDesk = ['desk', 'admin'].includes(role) // 非常時モードを切り替えられる
  // 非常時モード（デスクが手で切り替える）と、事象の一覧
  const [emergency, setEmergencyState] = useState(MAX_DEMO ? MAX_DEMO.emergency : NORMAL_STATE)
  const isEmergency = emergency.mode === 'emergency'
  const [incidents, setIncidents] = useState(MAX_DEMO ? MAX_DEMO.incidents : [])
  // 気象庁の発表（本番は気象庁のデータを1分ごとに取り込んだもの。お試しは見本）
  const [officialAlerts, setOfficialAlerts] = useState(
    db.isLive ? [] : MAX_DEMO ? MAX_DEMO.officials : DEMO_OFFICIAL,
  )
  const [officialOpen, setOfficialOpen] = useState(false)
  const [bandOpen, setBandOpen] = useState(false) // 狭い画面では帯を1行にたたむ（地図を広く見せる）
  const [filterIncident, setFilterIncident] = useState(null)
  const [emgForm, setEmgForm] = useState(null) // デスク用の切り替えパネル
  const [evacForm, setEvacForm] = useState(null) // デスクが市町村の避難情報を載せるパネル
  // 想定区域の地図（重ねる地図）と道路の案内
  const [layers, setLayers] = useState([])
  const [layerOpen, setLayerOpen] = useState(false)
  const [roadOpen, setRoadOpen] = useState(false)
  const [selectedId, setSelectedId] = useState(null)
  const [filterType, setFilterType] = useState(null) // null=すべて。一覧と地図の両方に効く
  const [sortMode, setSortMode] = useState('new')
  const [pane, setPane] = useState('list') // 狭い画面のタブ。一覧が既定
  const [form, setForm] = useState(null) // null | { type, text, isPublic, pos, status }
  const [commentDraft, setCommentDraft] = useState(null) // null | { postId, text }
  const [mergedNote, setMergedNote] = useState('') // 統合したときの案内
  const [lastActionAt, setLastActionAt] = useState({}) // `postId:項目` -> この端末で最後に操作した時刻
  const [, setNowTick] = useState(Date.now())
  const [updatedAt, setUpdatedAt] = useState({}) // 投稿id -> 更新を検知した時刻
  const prevSig = useRef(null)

  // 投稿の中身が変わったカードを一定時間だけ光らせる（他の人の更新に気づけるように）
  useEffect(() => {
    const sig = {}
    for (const p of posts) {
      sig[p.id] = [
        p.status,
        p.confirmCount || 0,
        p.changeCount || 0,
        p.reportCount || 0,
        (p.comments || []).length,
      ].join('|')
    }
    const prev = prevSig.current
    prevSig.current = sig
    if (!prev) return // 初回の読み込みは光らせない

    const now = Date.now()
    const hits = {}
    for (const id of Object.keys(sig)) {
      if (prev[id] !== undefined && prev[id] !== sig[id]) hits[id] = now // 中身が変わった
      else if (prev[id] === undefined) hits[id] = now // 新しく増えた
    }
    if (Object.keys(hits).length > 0) {
      setUpdatedAt((m) => ({ ...m, ...hits }))
      setTimeout(() => setNowTick(Date.now()), UPDATE_FLASH_MS + 200) // 光を消すための再描画
    }
  }, [posts])

  function isUpdated(id) {
    const t = updatedAt[id]
    return Boolean(t) && Date.now() - t < UPDATE_FLASH_MS
  }

  const updatedCount = posts.filter((p) => isUpdated(p.id)).length

  // DB から読み込み、誰かの更新を受け取ったら読み直す
  async function reload() {
    try {
      db.setCurrentUser(session?.user?.id)
      const [rows, cools, member, myRole, appState, incs, officials] = await Promise.all([
        db.fetchPosts(),
        db.fetchMyCooldowns(),
        db.checkMember(),
        db.fetchMyRole().catch(() => 'member'),
        db.fetchAppState().catch(() => null),
        db.fetchIncidents().catch(() => []),
        db.fetchOfficialAlerts().catch(() => []),
      ])
      setPosts(rows)
      setRole(myRole)
      setEmergencyState(appState || NORMAL_STATE)
      setIncidents(incs)
      setOfficialAlerts(officials)
      setLastActionAt(cools)
      setNetError(
        member
          ? ''
          : `このアカウント（${session?.user?.email || ''}）は招待リストに入っていないため、内容が表示されません。管理者に追加を依頼してください。`,
      )
    } catch (err) {
      setNetError(db.errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!db.isLive) return
    reload()
    return db.subscribe(() => reload())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 残り時間表示と時刻ラベルを更新するための定期再描画
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])

  // 非常時の帯の高さ（パネルを帯の下から出すために測る）
  const bandRef = useRef(null)
  const [bandH, setBandH] = useState(0)
  useLayoutEffect(() => {
    const el = bandRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBandH(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [isEmergency])

  // 非常時に入ったら、並びを非常時の順にし、災害に合う想定区域を重ねる。平時に戻ったら並びを戻す
  const prevMode = useRef('normal')
  useEffect(() => {
    if (prevMode.current !== 'emergency' && emergency.mode === 'emergency') {
      setSortMode('emergency')
      const k = HAZARD_TO_LAYER[emergency.hazard]
      if (k) setLayers((ls) => (ls.includes(k) ? ls : [...ls, k]))
    } else if (prevMode.current === 'emergency' && emergency.mode !== 'emergency') {
      setSortMode((m) => (m === 'emergency' ? 'new' : m))
    }
    prevMode.current = emergency.mode
  }, [emergency.mode, emergency.hazard])

  // デスクが非常時モードを切り替える（本番は DB、お試しは端末内だけ）
  async function applyEmergency(next) {
    const level = LEVELED_HAZARDS.includes(next.hazard) && next.level ? Number(next.level) : null
    if (db.isLive) {
      try {
        await db.setEmergency({ ...next, level })
        await reload()
        setEmgForm(null)
      } catch (err) {
        setNetError(db.errorMessage(err))
      }
      return
    }
    if (next.on) {
      let incId = emergency.incidentId
      const name = next.title.trim() || next.hazard
      if (!incId) {
        incId = `i${Date.now()}`
        setIncidents((prev) => [
          { id: incId, name, hazard: next.hazard, area: '', status: 'active', startedAt: Date.now() },
          ...prev,
        ])
      } else {
        setIncidents((prev) =>
          prev.map((i) => (i.id === incId ? { ...i, name, hazard: next.hazard } : i)),
        )
      }
      setEmergencyState({
        mode: 'emergency',
        source: 'manual',
        hazard: next.hazard,
        level,
        title: next.title.trim(),
        message: next.message.trim(),
        incidentId: incId,
        updatedAt: Date.now(),
      })
    } else {
      setIncidents((prev) =>
        prev.map((i) => (i.id === emergency.incidentId ? { ...i, status: 'closed' } : i)),
      )
      setEmergencyState(NORMAL_STATE)
    }
    setEmgForm(null)
  }

  function openEmgPanel() {
    setForm(null)
    setEvacForm(null)
    setEmgForm({
      hazard: emergency.hazard || '大雨',
      level: emergency.level ? String(emergency.level) : '',
      title: emergency.title,
      message: emergency.message,
      confirmOff: false,
    })
  }

  // ───────── 市町村の避難情報（デスクが手で載せる） ─────────
  function openEvacPanel() {
    setEmgForm(null)
    setForm(null)
    setEvacForm({ pref: '愛知県', city: '', level: '4', areas: '', url: '', error: '' })
  }

  const activeEvac = officialAlerts
    .filter((a) => a.category === 'evac' && a.active)
    .sort((a, b) => b.level - a.level || b.reportTime - a.reportTime)

  async function submitEvac() {
    const f = evacForm
    if (!f.city.trim()) {
      setEvacForm((x) => ({ ...x, error: '市町村を入れてください' }))
      return
    }
    if (db.isLive) {
      try {
        await db.addEvacuation(f)
        await reload()
        setEvacForm((x) => ({ ...x, city: '', areas: '', url: '', error: '' }))
      } catch (err) {
        setEvacForm((x) => ({ ...x, error: db.errorMessage(err) }))
      }
      return
    }
    const level = Number(f.level)
    const city = f.city.trim()
    const alert = {
      key: `evac:${f.pref}:${city}`,
      category: 'evac',
      hazard: '避難',
      prefName: f.pref,
      level,
      label: `レベル${level}${EVAC_LEVELS[level]}`,
      areas: f.areas.split(/[、,，\s]+/).filter(Boolean),
      headline: '',
      active: true,
      reportTime: Date.now(),
      url: f.url.trim(),
      sourceName: city,
    }
    setOfficialAlerts((prev) => [alert, ...prev.filter((a) => a.key !== alert.key)])
    setEvacForm((x) => ({ ...x, city: '', areas: '', url: '', error: '' }))
  }

  async function clearEvac(key) {
    if (db.isLive) {
      try {
        await db.clearEvacuation(key)
        await reload()
      } catch (err) {
        setEvacForm((x) => ({ ...x, error: db.errorMessage(err) }))
      }
      return
    }
    setOfficialAlerts((prev) => prev.map((a) => (a.key === key ? { ...a, active: false } : a)))
  }

  // お試しモードだけ：最大警戒（レベル5）の見本に切り替える
  function showMaxDemo() {
    const d = maxDemo()
    setOfficialAlerts(d.officials)
    setIncidents(d.incidents)
    setEmergencyState(d.emergency)
    setSortMode('emergency')
    setLayers((ls) => (ls.includes('flood') ? ls : [...ls, 'flood']))
    setEmgForm(null)
  }

  // お試しモードだけ：気象庁がレベル4を出したときの自動切り替えを再現する
  function simulateAuto() {
    const alert = {
      key: 'weather:230000:土砂災害',
      category: 'weather',
      hazard: '土砂災害',
      prefName: '愛知県',
      level: 4,
      label: 'レベル4土砂災害危険警報',
      areas: ['豊田市', '岡崎市'],
      headline: '土砂災害に厳重に警戒してください。',
      active: true,
      reportTime: Date.now(),
    }
    setOfficialAlerts((prev) => [alert, ...prev.filter((a) => a.key !== alert.key)])
    const incId = emergency.incidentId || `i${Date.now()}`
    if (!emergency.incidentId) {
      setIncidents((prev) => [
        { id: incId, name: '土砂災害（愛知県）', hazard: '土砂災害', area: '愛知県', status: 'active', startedAt: Date.now() },
        ...prev,
      ])
    }
    setEmergencyState({
      mode: 'emergency',
      source: 'auto',
      hazard: '土砂災害',
      level: 4,
      title: '気象庁の発表（愛知県 豊田市ほか）',
      message: alert.headline,
      incidentId: incId,
      updatedAt: Date.now(),
    })
    setEmgForm(null)
  }

  // 画面に出す気象庁の発表（強い順）
  const shownOfficial = officialAlerts
    .filter((a) => isShownOfficial(a))
    .sort((a, b) => officialRank(b) - officialRank(a) || b.reportTime - a.reportTime)

  function incidentName(id) {
    return incidents.find((i) => i.id === id)?.name || ''
  }

  // kind: 'status' | 'keep' | 'comment' | 'report'（項目ごとに独立して5分1回）
  function cooldownRemaining(id, kind) {
    const t = lastActionAt[`${id}:${kind}`]
    if (!t) return 0
    return Math.max(0, ACTION_COOLDOWN_MS - (Date.now() - t))
  }

  // 選択中カードに出す残り時間の案内（ロック中の項目だけ列挙）
  function lockNote(id) {
    const locked = [
      ['status', '状態変更'],
      ['keep', '👍継続中'],
      ['change', '⚠️変化あり'],
      ['report', '✕削除依頼'],
      ['comment', 'コメント'],
    ]
      .map(([k, label]) => ({ label, ms: cooldownRemaining(id, k) }))
      .filter((x) => x.ms > 0)
    if (locked.length === 0) return null
    return `同じ項目の操作は5分に1回です（${locked
      .map((x) => `${x.label} あと${Math.ceil(x.ms / 60000)}分`)
      .join('・')}）`
  }
  const mapRef = useRef(null)
  const cardRefs = useRef({})
  const cardsRef = useRef(null)
  const lastScrollTop = useRef(0)
  const [headerHidden, setHeaderHidden] = useState(false)

  // 地図が狭いとポップアップと右下のボタンが重なるので、その分だけボタンを上へ逃がす
  const popupRef = useRef(null)
  const fabRef = useRef(null)
  const [fabRaise, setFabRaise] = useState(0)

  // 現在地。取得するまでは null（地図・並び替え・投稿位置で共用する）
  const [myPos, setMyPos] = useState(null)
  const centerOnMyPos = useRef(false)
  const [geoState, setGeoState] = useState('idle') // idle | loading | ok | error
  const [geoError, setGeoError] = useState('')

  // 現在地を取得する。onDone があれば取得後に呼ぶ（投稿フォームで位置に使う等）
  function locateMe(onDone) {
    if (!navigator.geolocation) {
      setGeoState('error')
      setGeoError('この端末では現在地を取得できません')
      return
    }
    setGeoState('loading')
    setGeoError('')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = [pos.coords.latitude, pos.coords.longitude]
        setMyPos(p)
        setGeoState('ok')
        onDone?.(p)
      },
      (err) => {
        setGeoState('error')
        setGeoError(
          err.code === err.PERMISSION_DENIED
            ? '現在地の使用が許可されていません'
            : '現在地を取得できませんでした',
        )
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
    )
  }

  // 現在地へ地図を移動（未取得なら取得してから移動）。縮尺25m相当まで寄せて中心に置く
  function goToMyPos() {
    // 狭い画面では地図タブへ切り替えた直後まだサイズ0なので、描画されるまで数回試す
    const move = (p, tries = 0) => {
      const map = mapRef.current
      if (!map) return
      try {
        if (map.getSize().x > 0) {
          map.invalidateSize()
          map.setView(p, MY_POS_ZOOM)
        } else if (tries < 12) {
          setTimeout(() => move(p, tries + 1), 60)
        }
      } catch {
        // 描画途中の Leaflet 内部エラーは無視
      }
    }
    centerOnMyPos.current = true // タブ切替時の「選択中の一件へ寄せる」処理より優先する
    setPane('map')
    if (myPos) move(myPos)
    else locateMe((p) => move(p))
  }

  // ポップアップと右下ボタンが横方向で重なるときだけ、ボタンをポップアップの上へ持ち上げる
  useLayoutEffect(() => {
    function measure() {
      const popup = popupRef.current
      const fab = fabRef.current
      if (!popup || !fab) {
        setFabRaise(0)
        return
      }
      const pr = popup.getBoundingClientRect()
      const fr = fab.getBoundingClientRect()
      // 上下位置は持ち上げで変わるので、横方向の重なりだけで判定する（判定が振動しない）
      const overlapsSideways = pr.right > fr.left - 8
      setFabRaise(overlapsSideways ? Math.round(pr.height) + 26 : 0)
    }
    measure()
    window.addEventListener('resize', measure)
    // 画面幅やポップアップの高さが変わったときも測り直す
    const ro = new ResizeObserver(measure)
    if (popupRef.current) ro.observe(popupRef.current)
    if (fabRef.current) ro.observe(fabRef.current)
    return () => {
      window.removeEventListener('resize', measure)
      ro.disconnect()
    }
  })

  // 一覧を下へスクロールするとヘッダーを隠し、上へ戻すと再表示する
  function onCardsScroll(e) {
    const top = e.currentTarget.scrollTop
    const prev = lastScrollTop.current
    if (Math.abs(top - prev) < 8) return // 小さな揺れは無視
    setHeaderHidden(top > prev && top > 60)
    lastScrollTop.current = top
  }

  const selected = posts.find((p) => p.id === selectedId) || null

  // 確認待ち・非公開の投稿は、投稿した本人と記者・デスクにだけ見せる（本番はデータベース側でも守る）
  const visible = useMemo(() => {
    const allowed = posts.filter(
      (p) => (p.reviewState || 'approved') === 'approved' || p.mine || isStaff,
    )
    const byIncident = filterIncident
      ? allowed.filter((p) => p.incidentId === filterIncident)
      : allowed
    return filterType ? byIncident.filter((p) => p.type === filterType) : byIncident
  }, [posts, filterType, filterIncident, isStaff])
  const sorted = useMemo(() => {
    const arr = [...visible]
    const byNew = (a, b) => lastActivityAt(b) - lastActivityAt(a) // 最終更新が新しい順
    switch (sortMode) {
      case 'near':
        if (!myPos) return arr.sort(byNew) // 現在地が未取得のときは新しい順のまま
        return arr.sort(
          (a, b) =>
            distanceMeters(myPos, [a.lat, a.lng]) - distanceMeters(myPos, [b.lat, b.lng]),
        )
      case 'status':
        return arr.sort(
          (a, b) =>
            STATUS_RANK[a.status || 'ok'] - STATUS_RANK[b.status || 'ok'] || byNew(a, b),
        )
      case 'emergency': {
        const rank = (p) => (p.type === DANGER ? 0 : p.type === 'ライフライン' ? 1 : 2)
        return arr.sort(
          (a, b) =>
            rank(a) - rank(b) ||
            (rank(a) === 2 ? STATUS_RANK[a.status || 'ok'] - STATUS_RANK[b.status || 'ok'] : 0) ||
            byNew(a, b),
        )
      }
      case 'confirm':
        return arr.sort((a, b) => (b.confirmCount || 0) - (a.confirmCount || 0) || byNew(a, b))
      case 'active':
        return arr.sort(
          (a, b) => (b.comments || []).length - (a.comments || []).length || byNew(a, b),
        )
      case 'type':
        return arr.sort(
          (a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || byNew(a, b),
        )
      default:
        return arr.sort(byNew)
    }
  }, [visible, sortMode, myPos])
  const publicCount = visible.filter((p) => p.isPublic).length

  // 絞り込みで選択中の一件が消えるときは選択も解除する
  function changeFilter(type) {
    setFilterType(type)
    if (type && selected && selected.type !== type) {
      setSelectedId(null)
    }
  }

  // 地図側で選ばれたとき、一覧の該当カードへスクロール
  useEffect(() => {
    const card = cardRefs.current[selectedId]
    if (card && cardsRef.current) {
      scrollCardIntoView(cardsRef.current, card)
    }
  }, [selectedId])

  // 狭い画面で地図タブへ切り替えた直後、Leaflet にサイズを再計算させ、
  // 一覧で選択済みの一件があればその位置へ合わせる（非表示中は飛べないため）
  useEffect(() => {
    if (pane === 'map') {
      setTimeout(() => {
        const map = mapRef.current
        if (!map) return
        try {
          map.invalidateSize()
          if (centerOnMyPos.current) {
            centerOnMyPos.current = false // 現在地ボタン経由のときは寄せ直さない
            return
          }
          const sel = posts.find((p) => p.id === selectedId)
          if (sel && sel.isPublic) {
            map.setView([sel.lat, sel.lng], Math.max(map.getZoom(), 15))
          }
        } catch {
          // 描画途中の Leaflet 内部エラーは無視
        }
      }, 60)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pane])

  // DB へ書き込み、成功したら読み直す。失敗したら理由を画面に出す
  async function runLive(id, kind, fn) {
    markAction(id, kind) // 連打を止めるため先に印を付ける
    try {
      await fn()
      setNetError('')
      await reload()
    } catch (err) {
      setNetError(db.errorMessage(err))
      await reload()
    }
  }

  function markAction(id, kind) {
    setLastActionAt((m) => ({ ...m, [`${id}:${kind}`]: Date.now() }))
  }

  // 👍 継続中：訪れた人が「情報は今も有効」と報告する
  function confirmPost(e, id) {
    e.stopPropagation() // カードの選択切替やピン移動を起こさない
    if (cooldownRemaining(id, 'keep') > 0) return
    if (db.isLive) return runLive(id, 'keep', () => db.reactPost(id, 'keep'))
    setPosts((prev) =>
      prev.map((p) =>
        p.id === id
          ? { ...p, confirmCount: (p.confirmCount || 0) + 1, lastConfirmedAt: Date.now() }
          : p,
      ),
    )
    markAction(id, 'keep')
  }

  // ⚠️ 変化あり：状況が変わったという報告（コメントとは独立）
  function reportChange(e, id) {
    e.stopPropagation()
    if (cooldownRemaining(id, 'change') > 0) return
    if (db.isLive) return runLive(id, 'change', () => db.reactPost(id, 'change'))
    setPosts((prev) =>
      prev.map((p) =>
        p.id === id
          ? { ...p, changeCount: (p.changeCount || 0) + 1, lastChangedAt: Date.now() }
          : p,
      ),
    )
    markAction(id, 'change')
  }

  // 営業状態の変更（プルダウン）。項目「状態変更」として5分に1回
  function changeStatus(id, status) {
    if (cooldownRemaining(id, 'status') > 0) return
    if (db.isLive) return runLive(id, 'status', () => db.setPostStatus(id, status))
    setPosts((prev) => prev.map((p) => (p.id === id ? { ...p, status } : p)))
    markAction(id, 'status')
  }

  function submitComment() {
    if (!commentDraft || !commentDraft.text.trim()) return
    const { postId, text } = commentDraft
    if (cooldownRemaining(postId, 'comment') > 0) return
    if (db.isLive) {
      setCommentDraft(null)
      runLive(postId, 'comment', () => db.addComment(postId, text))
      return
    }
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              comments: [
                ...(p.comments || []),
                { id: `c${Date.now()}`, text: text.trim(), createdAt: Date.now() },
              ],
            }
          : p,
      ),
    )
    setCommentDraft(null)
    markAction(postId, 'comment')
  }

  // ！ 削除依頼：3件を超えたら投稿ごと削除する
  function reportPost(e, id) {
    e.stopPropagation()
    if (cooldownRemaining(id, 'report') > 0) return
    if (db.isLive) {
      return runLive(id, 'report', async () => {
        const r = await db.reactPost(id, 'report')
        if (r === 'deleted' && selectedId === id) setSelectedId(null)
      })
    }
    const target = posts.find((p) => p.id === id)
    const newCount = (target?.reportCount || 0) + 1
    if (newCount > 3) {
      setPosts((prev) => prev.filter((p) => p.id !== id))
      if (selectedId === id) setSelectedId(null)
      if (commentDraft?.postId === id) setCommentDraft(null)
    } else {
      setPosts((prev) =>
        prev.map((p) => (p.id === id ? { ...p, reportCount: newCount } : p)),
      )
      if (commentDraft?.postId === id) setCommentDraft(null)
    }
    markAction(id, 'report')
  }

  // 記者・デスクが確認待ちの投稿を公開する／しない
  function reviewPost(e, id, approve) {
    e.stopPropagation()
    if (db.isLive) {
      ;(async () => {
        try {
          await db.reviewPost(id, approve)
          await reload()
          setNetError('')
        } catch (err) {
          setNetError(db.errorMessage(err))
        }
      })()
      return
    }
    setPosts((prev) =>
      prev.map((q) => (q.id === id ? { ...q, reviewState: approve ? 'approved' : 'rejected' } : q)),
    )
  }

  // 同じ場所への投稿かどうか。ジャンルが違えば別の投稿として扱う（同じ建物のトイレとATM等）
  function findDuplicate(cand) {
    const norm = (s) => (s || '').trim().replace(/\s+/g, '').toLowerCase()
    const key = norm(cand.brand) + norm(cand.name)
    return posts.find((p) => {
      if (p.type !== cand.type) return false
      if ((p.subtype || '') !== (cand.subtype || '')) return false
      if ((p.reviewState || 'approved') !== 'approved') return false
      const sameName = key.length > 0 && norm(p.brand) + norm(p.name) === key
      const near = distanceMeters([p.lat, p.lng], [cand.lat, cand.lng]) <= 30
      return sameName || near
    })
  }

  // 投稿に足りないもの（入れる順）
  function missingFields(f) {
    if (!f) return []
    const m = []
    if (SUBTYPES[f.type] && !f.subtype) m.push('subtype')
    if (!f.name.trim()) m.push('name')
    if (!f.text.trim()) m.push('text')
    if (!f.pos) m.push('pos')
    return m
  }
  const FIELD_LABEL = { subtype: '種類', name: '名前', text: '内容', pos: '位置' }
  const formMissing = missingFields(form)
  const showMissing = (k) => form?.tried && formMissing.includes(k)

  // 書きかけかどうか（離れるときに確かめる）
  const formDirty = Boolean(
    form && (form.brand.trim() || form.name.trim() || form.area.trim() || form.text.trim() || form.pos),
  )

  // 書きかけのまま再読み込み・ページを閉じようとしたら、ブラウザの確認を出す
  useEffect(() => {
    if (!formDirty) return
    const warn = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [formDirty])

  // 狭い画面で「地図で選ぶ」：フォームを細い帯にして地図を見せる
  function startPickOnMap() {
    setPane('map')
    setForm((f) => ({ ...f, picking: true }))
  }

  function submitForm() {
    if (!form) return
    if (formMissing.length) {
      // 押せないボタンにせず、足りないところを赤く示して、最初の欄へ移る
      setForm((f) => ({ ...f, tried: true }))
      const first = formMissing[0]
      if (first === 'name' || first === 'text') document.getElementById(`form-${first}`)?.focus()
      return
    }
    const needsReview = REVIEWED_SUBTYPES.includes(form.subtype) && form.type === DANGER
    const p = {
      id: `u${Date.now()}`,
      type: form.type,
      subtype: SUBTYPES[form.type] ? form.subtype : null,
      reviewState: needsReview && !isStaff ? 'pending' : 'approved',
      incidentId: isEmergency ? emergency.incidentId : null, // 非常時は今の事象に紐づける
      mine: true,
      brand: form.brand.trim(),
      name: form.name.trim(),
      area: form.area.trim(),
      body: form.text.trim(),
      lat: form.pos[0],
      lng: form.pos[1],
      isPublic: form.isPublic,
      createdAt: Date.now(),
      status: form.status,
      comments: [],
      reportCount: 0,
    }
    if (db.isLive) {
      setForm(null)
      setFilterType(null)
      ;(async () => {
        try {
          const before = posts.length
          const id = await db.createPost(p)
          await reload()
          setSelectedId(id)
          // 件数が増えていなければ既存の投稿に統合された
          setMergedNote(
            posts.length === before && posts.some((q) => q.id === id)
              ? '同じ場所の投稿があったので、その掲示板に書き込みました'
              : '',
          )
          setNetError('')
        } catch (err) {
          setNetError(db.errorMessage(err))
        }
      })()
      return
    }

    // 同じ場所・同じジャンルの投稿が既にあれば、新規に立てず書き込みとして足す（確認待ちは統合しない）
    const dup = p.reviewState === 'approved' ? findDuplicate(p) : null
    if (dup) {
      setPosts((prev) =>
        prev.map((q) =>
          q.id === dup.id
            ? {
                ...q,
                status: p.status, // 最新の状態で更新する
                incidentId: q.incidentId || p.incidentId,
                comments: [
                  ...(q.comments || []),
                  { id: `c${Date.now()}`, text: p.body, createdAt: Date.now() },
                ],
              }
            : q,
        ),
      )
      setMergedNote(`同じ場所の投稿があったので「${[dup.brand, dup.name].filter(Boolean).join(' ')}」に書き込みました`)
      setSelectedId(dup.id)
    } else {
      setPosts((prev) => [p, ...prev])
      setMergedNote('')
      setSelectedId(p.id)
    }
    setForm(null)
    setFilterType(null) // 投稿した一件が絞り込みで隠れないようにする
  }

  // カード1件の描画。一覧と地図上のポップアップで同じ見た目を使う
  function renderCard(p, inPopup = false) {
    return (
      <article
        key={p.id}
        ref={inPopup ? undefined : (el) => (cardRefs.current[p.id] = el)}
        className={`card card-st-${p.status || 'ok'}${
          p.id === selectedId ? ' card-selected' : ''
        }${inPopup ? ' card-in-popup' : ''}${isUpdated(p.id) ? ' card-updated' : ''}${
          p.type === DANGER ? ' card-danger' : ''
        }`}
        onClick={() => setSelectedId(p.id)}
      >
        <div className="card-upper">
          <div
            className={`card-icon${p.type === DANGER ? ' icon-danger' : ''}`}
            style={{ background: iconFill(p.type), borderColor: iconFill(p.type) }}
            role="img"
            aria-label={p.type}
          >
            <span className="icon-glyph">{iconEmoji(p)}</span>
          </div>
          <div className="card-main">
            <div className="card-top">
              <div className="card-chips">
                <span className="type-chip">{p.type}</span>
                {p.subtype && (
                  <span className={`subtype-chip${p.type === DANGER ? ' subtype-danger' : ''}`}>
                    {subtypeEmoji(p.type, p.subtype)} {p.subtype}
                  </span>
                )}
                {p.incidentId && incidentName(p.incidentId) && (
                  <span className="incident-chip" title="この投稿が紐づいている事象">
                    📌 {incidentName(p.incidentId)}
                  </span>
                )}
                <span
                  className={`status-badge status-select-wrap st-${p.status || 'ok'}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <select
                    value={p.status || 'ok'}
                    disabled={cooldownRemaining(p.id, 'status') > 0}
                    aria-label="状態を変更（5分に1回）"
                    title={
                      cooldownRemaining(p.id, 'status') > 0
                        ? '状態の変更は5分に1回です'
                        : '状態を変更できます'
                    }
                    onChange={(e) => changeStatus(p.id, e.target.value)}
                  >
                    {Object.keys(STATUS_META).map((k) => (
                      <option key={k} value={k}>
                        {statusLabel(p.type, k)}
                      </option>
                    ))}
                  </select>
                </span>
              </div>
              {isUpdated(p.id) && <span className="update-flag">⚡ 更新</span>}
              <span
                className="time"
                title={
                  (p.comments || []).length
                    ? '最後の書き込みからの経過時間'
                    : '投稿からの経過時間'
                }
              >
                {timeLabel(lastActivityAt(p))}
              </span>
            </div>
            {p.reviewState === 'pending' && (
              <div className="review-banner" onClick={(e) => e.stopPropagation()}>
                <p className="review-text">
                  🕒 確認待ち：記者・デスクが確認してから公開されます。今は
                  {isStaff ? '投稿した人と記者・デスク' : 'あなたと記者・デスク'}にだけ見えています。
                </p>
                {isStaff && (
                  <div className="review-actions">
                    <button className="review-ok" onClick={(e) => reviewPost(e, p.id, true)}>
                      公開する
                    </button>
                    <button className="review-ng" onClick={(e) => reviewPost(e, p.id, false)}>
                      公開しない
                    </button>
                  </div>
                )}
              </div>
            )}
            {p.reviewState === 'rejected' && (
              <div className="review-banner review-rejected">
                <p className="review-text">この投稿は公開されませんでした（投稿した人と記者・デスクにだけ見えています）。</p>
              </div>
            )}
            <h3 className="card-title">
              {p.brand && <span className="title-brand">{p.brand}</span>}
              <span className="title-name">{p.name}</span>
              <span className="title-area">{p.area}</span>
              {myPos && (
                <span className="title-dist">
                  {distanceLabel(distanceMeters(myPos, [p.lat, p.lng]))}
                </span>
              )}
            </h3>
            {!p.isPublic && (
              <div className="card-meta">
                <span className="loc-private">位置：非公開</span>
              </div>
            )}
            {/* 掲示板：新しい書き込みが上。いちばん下が最初の書き込み */}
            {(() => {
              const entries = [
                ...[...(p.comments || [])].reverse(),
                { id: `${p.id}-body`, text: p.body, createdAt: p.createdAt },
              ]
              const open = p.id === selectedId
              const shown = open ? entries : entries.slice(0, 2)
              return (
                <div
                  className={`board${open && entries.length > 6 ? ' board-scroll' : ''}`}
                  onClick={(e) => open && e.stopPropagation()}
                >
                  {shown.map((e) => (
                    <p key={e.id} className="board-line">
                      {e.text}
                      <span className="board-time">・{timeLabel(e.createdAt)}</span>
                    </p>
                  ))}
                  {entries.length > shown.length && (
                    <p className="board-more">
                      ほか{entries.length - shown.length}件の書き込み
                    </p>
                  )}
                </div>
              )
            })()}
            {p.id === selectedId && (
              <div className="comment-form" onClick={(e) => e.stopPropagation()}>
                <input
                  value={commentDraft?.postId === p.id ? commentDraft.text : ''}
                  placeholder="今どう？"
                  disabled={cooldownRemaining(p.id, 'comment') > 0}
                  onChange={(e) => setCommentDraft({ postId: p.id, text: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitComment()
                  }}
                />
                <button
                  className="comment-send"
                  disabled={
                    cooldownRemaining(p.id, 'comment') > 0 ||
                    !(commentDraft?.postId === p.id && commentDraft.text.trim())
                  }
                  onClick={submitComment}
                >
                  送信
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="react-row">
          <button
            className="react-btn react-keep"
            disabled={cooldownRemaining(p.id, 'keep') > 0}
            title="情報は今も有効（5分に1回）"
            onClick={(e) => confirmPost(e, p.id)}
          >
            <span className="react-label">👍 継続中</span>
            <span className="react-count">{p.confirmCount || 0}</span>
          </button>
          <button
            className="react-btn react-change"
            disabled={cooldownRemaining(p.id, 'change') > 0}
            title="状況が変わっていた（5分に1回）"
            onClick={(e) => reportChange(e, p.id)}
          >
            <span className="react-label">⚠️ 変化あり</span>
            <span className="react-count">{p.changeCount || 0}</span>
          </button>
          <button
            className="react-btn react-report"
            disabled={cooldownRemaining(p.id, 'report') > 0}
            title="投稿の削除を依頼する（3件を超えると削除・5分に1回）"
            onClick={(e) => reportPost(e, p.id)}
          >
            <span className="react-label">✕ 削除依頼</span>
            <span className="react-count">{p.reportCount || 0}</span>
          </button>
        </div>
        {p.id === selectedId && lockNote(p.id) && (
          <p className="cooldown-note">{lockNote(p.id)}</p>
        )}
      </article>
    )
  }

  return (
    <div
      className={`app pane-${pane}${isEmergency ? ' app-emg' : ''}`}
      style={{ '--fab-raise': `${fabRaise}px`, '--emg-band-h': `${bandH}px` }}
    >
      <header className={headerHidden ? 'header header-hidden' : 'header'}>
        <h1 className="header-title">
          ご近所情報ボード <span className="proto-tag">骨格プロトタイプ</span>
        </h1>
        {isDesk && (
          <button
            className={`emg-switch${isEmergency ? ' emg-switch-on' : ''}`}
            aria-label="非常時モードの切り替え（デスク）"
            onClick={() => (emgForm ? setEmgForm(null) : openEmgPanel())}
          >
            {isEmergency ? '🚨 非常時' : '🚨 平時'}
          </button>
        )}
        {!db.isLive && (
          <span className="genre-select-wrap role-switch">
            <select
              value={isStaff ? 'desk' : 'member'}
              aria-label="お試し：見え方の切り替え"
              title="お試しモードだけの切り替えです"
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="member">👤 住民の見え方</option>
              <option value="desk">📰 デスクの見え方</option>
            </select>
          </span>
        )}
        {db.isLive && session && (
          <button
            className="signout"
            title={session.user?.email || ''}
            onClick={() => db.supabase.auth.signOut()}
          >
            ログアウト
          </button>
        )}
      </header>

      {isEmergency && (
        <div
          className={`emg-band${bandOpen ? '' : ' emg-band-compact'}`}
          ref={bandRef}
          role="status"
          aria-live="polite"
        >
          {!db.isLive && (
            <p className="demo-mark">🧪 見本の画面です。実際の発表・避難情報ではありません</p>
          )}
          <div className="emg-band-main">
            {!db.isLive && <span className="demo-chip">🧪見本</span>}
            <span className="emg-tag">
              🚨<span className="emg-tag-text"> 非常時</span>
            </span>
            {emergency.source === 'auto' && (
              <span
                className="emg-auto"
                title="気象庁の発表をもとに自動で切り替わりました。平時に戻すのはデスクです。"
              >
                自動
              </span>
            )}
            {emergency.level && LEVELS[emergency.level] && (
              <span
                className="emg-level"
                style={{
                  background: LEVELS[emergency.level].bg,
                  color: LEVELS[emergency.level].fg,
                }}
              >
                {levelLabel(emergency.level, emergency.hazard)}
              </span>
            )}
            <strong className="emg-title">{emergency.title || emergency.hazard}</strong>
            {emergency.message && <span className="emg-msg">{emergency.message}</span>}
          </div>
          <button
            className="emg-more"
            aria-expanded={bandOpen}
            aria-label={bandOpen ? '帯をたたむ' : '帯をひらいて、お知らせを読む'}
            onClick={() => setBandOpen((o) => !o)}
          >
            {bandOpen ? '▲' : '▼'}
          </button>
          <button className="emg-road" onClick={() => setRoadOpen(true)}>
            🛣️ 道路
          </button>
        </div>
      )}

      {shownOfficial.length > 0 && (
        <div className="official-strip" role="region" aria-label="公式の発表">
          <button
            className="official-head"
            aria-expanded={officialOpen}
            onClick={() => setOfficialOpen((o) => !o)}
          >
            <span className="official-title">
              🏛️<span className="official-title-text"> 公式の発表</span>
              {!db.isLive && <span className="demo-mark-inline">（見本）</span>}
            </span>
            {(officialOpen ? shownOfficial : shownOfficial.slice(0, 1)).map((a) => (
              <span key={a.key} className="official-item">
                <span
                  className="official-chip"
                  style={{ background: officialColor(a).bg, color: officialColor(a).fg }}
                >
                  {officialLabel(a)}
                </span>
                <span className="official-where">{officialWhere(a)}</span>
                <span className="official-time">
                  {new Date(a.reportTime).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}
                  発表
                </span>
              </span>
            ))}
            {!officialOpen && shownOfficial.length > 1 && (
              <span className="official-more">ほか{shownOfficial.length - 1}件 ▼</span>
            )}
          </button>
          {officialOpen && (
            <p className="official-note">
              {shownOfficial[0].headline && <>{shownOfficial[0].headline}　</>}
              出典：
              {[...new Set(shownOfficial.map(officialSource))].map((name, i) => {
                const evac = shownOfficial.find((a) => a.category === 'evac' && a.sourceName === name)
                const href = name === '気象庁' ? JMA_WARNING_URL : evac?.url
                return (
                  <span key={name}>
                    {i > 0 && '・'}
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer">
                        {name}
                      </a>
                    ) : (
                      name
                    )}
                  </span>
                )
              })}
              （発表をそのまま載せています。
              {shownOfficial.some((a) => a.category === 'evac') &&
                '避難情報は、デスクが市町村の発表を確かめて載せたものです。'}
              最新の情報は発表元で確かめてください）
            </p>
          )}
        </div>
      )}

      <nav className="tabs">
        <button
          className={pane === 'list' ? 'tab tab-active' : 'tab'}
          onClick={() => setPane('list')}
        >
          一覧
        </button>
        <button
          className={pane === 'map' ? 'tab tab-active' : 'tab'}
          onClick={() => setPane('map')}
        >
          地図
        </button>
      </nav>

      <main className="main">
        <section className={`list-pane${pane === 'list' ? ' pane-active' : ''}`}>
          <div className="list-head">
            <span className="genre-select-wrap">
              <select
                value={filterType ?? ''}
                aria-label="ジャンルで絞り込み"
                title="ジャンルで絞り込めます"
                onChange={(e) => changeFilter(e.target.value || null)}
              >
                <option value="">🗂️ 全ジャンル</option>
                {TYPE_ORDER.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_EMOJI[t]} {t}
                  </option>
                ))}
              </select>
            </span>
            <span className="genre-select-wrap">
              <select
                value={sortMode}
                aria-label="並び替え"
                title="並び替えできます"
                onChange={(e) => {
                  const v = e.target.value
                  setSortMode(v)
                  if (v === 'near' && !myPos) locateMe() // 近い順は現在地が要る
                }}
              >
                {(isEmergency ? [EMERGENCY_SORT, ...SORT_OPTIONS] : SORT_OPTIONS).map((o) => (
                  <option key={o.value} value={o.value}>
                    ↕ {o.label}
                  </option>
                ))}
              </select>
            </span>
            {incidents.length > 0 && (
              <span className="genre-select-wrap incident-select">
                <select
                  value={filterIncident ?? ''}
                  aria-label="事象で絞り込み"
                  title="事象で絞り込めます"
                  onChange={(e) => setFilterIncident(e.target.value || null)}
                >
                  <option value="">📌 全事象</option>
                  {incidents.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.status === 'active' ? '🔴' : '⚪'} {i.name}
                    </option>
                  ))}
                </select>
              </span>
            )}
          </div>
          <div className="list-sub">
            {loading && <span className="sort-warn">読み込んでいます…</span>}
            {updatedCount > 0 && (
              <span className="updated-note">⚡ {updatedCount}件が更新されました</span>
            )}
            {netError && (
              <span className="net-error" onClick={() => setNetError('')}>
                ⚠️ {netError}
              </span>
            )}
            {mergedNote && (
              <span className="merged-note" onClick={() => setMergedNote('')}>
                🔗 {mergedNote}
              </span>
            )}
            <span className="count">
              <strong className="count-num">{visible.length}</strong>
              件（地図 {publicCount}件）
            </span>
            {sortMode === 'near' && !myPos && (
              <span className="sort-warn">
                {geoState === 'loading'
                  ? '現在地を取得しています…'
                  : `${geoError || '現在地が必要です'}（新しい順で表示中）`}
              </span>
            )}
          </div>

          <div className="cards" ref={cardsRef} onScroll={onCardsScroll}>
            {sorted.length === 0 && (
              <p className="empty-note">この種類の投稿はまだありません。</p>
            )}
            {sorted.map((p) => renderCard(p))}
          </div>
        </section>

        <section className={`map-pane${pane === 'map' ? ' pane-active' : ''}`}>
          {/* 想定区域の地図（重ねる地図）と道路の案内 */}
          <div className="layer-ctl">
            <button
              className={`layer-btn${layers.length ? ' layer-btn-on' : ''}`}
              aria-expanded={layerOpen}
              onClick={() => setLayerOpen((o) => !o)}
            >
              🗺️ 想定区域{layers.length ? `（${layers.length}）` : ''}
            </button>
            {layerOpen && (
              <div className="layer-panel">
                <p className="layer-head">重ねる地図</p>
                {HAZARD_LAYERS.map((l) => (
                  <label key={l.key} className="layer-option">
                    <input
                      type="checkbox"
                      checked={layers.includes(l.key)}
                      onChange={(e) =>
                        setLayers((ls) =>
                          e.target.checked ? [...ls, l.key] : ls.filter((k) => k !== l.key),
                        )
                      }
                    />
                    <span className="layer-text">
                      <span className="layer-label">
                        {l.emoji} {l.label}
                      </span>
                      <span className="layer-note">{l.note}</span>
                    </span>
                  </label>
                ))}
                <p className="layer-caution">
                  今の被害ではなく「想定される区域」です。色のない場所が安全という意味ではありません。
                  色の意味（凡例）は{' '}
                  <a href="https://disaportal.gsi.go.jp/" target="_blank" rel="noopener noreferrer">
                    ハザードマップポータルサイト
                  </a>
                  で確かめてください（出典：同サイト）
                </p>
                <button
                  className="layer-road"
                  onClick={() => {
                    setLayerOpen(false)
                    setRoadOpen(true)
                  }}
                >
                  🛣️ 道路の案内
                </button>
              </div>
            )}
          </div>
          {/* 地図上のポップアップ：選択中の一件をカードで重ねて表示 */}
          {selected && (
            <div className="map-popup" ref={popupRef}>
              <button
                className="popup-close"
                aria-label="閉じる"
                title="閉じる"
                onClick={() => setSelectedId(null)}
              >
                ✕
              </button>
              {renderCard(selected, true)}
            </div>
          )}
          <MapContainer
            center={CENTER}
            zoom={14}
            maxZoom={19}
            ref={mapRef}
            className="map"
            zoomControl={false}
          >
            {/* 縮尺ボタンは右下、縮尺バーは左下 */}
            <ZoomControl position="bottomright" />
            <ScaleControl position="bottomleft" metric imperial={false} />
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
              maxZoom={19}
            />
            {HAZARD_LAYERS.filter((l) => layers.includes(l.key)).flatMap((l) =>
              l.urls.map((u, i) => (
                <TileLayer
                  key={`${l.key}-${i}`}
                  url={u}
                  opacity={0.6}
                  zIndex={10}
                  minZoom={2}
                  maxNativeZoom={17}
                  maxZoom={19}
                  attribution={HAZARD_ATTRIBUTION}
                />
              )),
            )}
            {visible
              .filter((p) => p.isPublic)
              .map((p) => (
                <Marker
                  key={p.id}
                  position={[p.lat, p.lng]}
                  icon={pinIcon(p, p.id === selectedId, isUpdated(p.id))}
                  zIndexOffset={p.id === selectedId ? 1000 : p.type === DANGER ? 600 : 0}
                  eventHandlers={{ click: () => setSelectedId(p.id) }}
                >
                  <Tooltip>
                    {TYPE_EMOJI[p.type]} {[p.brand, p.name].filter(Boolean).join(' ')}
                  </Tooltip>
                </Marker>
              ))}
            {form?.pos && <Marker position={form.pos} icon={draftIcon()} />}
            {myPos && (
              <Marker position={myPos} icon={myPosIcon()} zIndexOffset={500}>
                <Tooltip>現在地</Tooltip>
              </Marker>
            )}
            <FlyToSelected post={selected} />
            <MapClickPicker enabled={!!form} onPick={(pos) => setForm((f) => ({ ...f, pos, picking: false }))} />
          </MapContainer>
        </section>
      </main>

      {form && form.picking && (
        <div className="form-panel form-picking" role="dialog" aria-label="投稿の位置を選ぶ">
          <p className="picking-text">📍 地図をタップして、場所を選んでください</p>
          <button type="button" className="emg-cancel" onClick={() => setForm((f) => ({ ...f, picking: false }))}>
            フォームに戻る
          </button>
        </div>
      )}

      {form && !form.picking && (
        <div className="form-panel">
          <p className="form-legend">
            <span className="req">必須</span> の欄を入れると投稿できます
          </p>
          <div className="form-row">
            <label htmlFor="form-type">ジャンル</label>
            <select
              id="form-type"
              value={form.type}
              onChange={(e) => {
                const type = e.target.value
                // 危険地帯・ライフラインは「起きていること」を知らせる投稿なので、初期値を停止側にする
                const status = type === DANGER || type === 'ライフライン' ? 'closed' : 'ok'
                setForm((f) => ({ ...f, type, subtype: '', status }))
              }}
            >
              {TYPE_ORDER.map((t) => (
                <option key={t} value={t}>
                  {TYPE_EMOJI[t]} {t}
                </option>
              ))}
            </select>
          </div>
          {SUBTYPES[form.type] && (
            <div className={`form-row${showMissing('subtype') ? ' form-missing' : ''}`}>
              <label>
                種類<span className="req">必須</span>
              </label>
              <div className="status-select" role="group" aria-label="種類">
                {SUBTYPES[form.type].map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    className={`status-option subtype-option${form.subtype === st.key ? ' subtype-active' : ''}`}
                    onClick={() => setForm((f) => ({ ...f, subtype: st.key }))}
                  >
                    {st.emoji} {st.key}
                  </button>
                ))}
              </div>
            </div>
          )}
          {form.type === DANGER && REVIEWED_SUBTYPES.includes(form.subtype) && (
            <p className="form-note form-warn">
              人物について（名前・顔・服装・車のナンバーなど）は書かないでください。記者・デスクが確認してから公開されます。
            </p>
          )}
          <div className="form-row">
            <label htmlFor="form-brand">
              ブランド<span className="opt">任意</span>
            </label>
            <input
              id="form-brand"
              value={form.brand}
              placeholder="例：セブンイレブン（なければ空欄）"
              onChange={(e) => setForm((f) => ({ ...f, brand: e.target.value }))}
            />
          </div>
          <div className={`form-row${showMissing('name') ? ' form-missing' : ''}`}>
            <label htmlFor="form-name">
              名前<span className="req">必須</span>
            </label>
            <input
              id="form-name"
              value={form.name}
              placeholder="例：水道町店、〇〇公園 北口"
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>
          <div className="form-row">
            <label htmlFor="form-area">
              所在地<span className="opt">任意</span>
            </label>
            <input
              id="form-area"
              value={form.area}
              placeholder="例：中央区水道町"
              onChange={(e) => setForm((f) => ({ ...f, area: e.target.value }))}
            />
          </div>
          <div className={`form-row${showMissing('text') ? ' form-missing' : ''}`}>
            <label htmlFor="form-text">
              内容<span className="req">必須</span>
            </label>
            <input
              id="form-text"
              value={form.text}
              placeholder="例：トイレ開放中。紙もあります"
              onChange={(e) => setForm((f) => ({ ...f, text: e.target.value }))}
            />
          </div>
          <div className="form-row">
            <label>状態</label>
            <div className="status-select" role="group" aria-label="営業状態">
              {Object.keys(STATUS_META).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={`status-option st-${key}${form.status === key ? ' status-option-active' : ''}`}
                  onClick={() => setForm((f) => ({ ...f, status: key }))}
                >
                  {statusLabel(form.type, key)}
                </button>
              ))}
            </div>
          </div>
          <div className={`form-row${showMissing('pos') ? ' form-missing' : ''}`}>
            <label>
              位置<span className="req">必須</span>
            </label>
            <div className="pos-field">
              <button
                type="button"
                className="use-mypos"
                disabled={geoState === 'loading'}
                onClick={() => {
                  if (myPos) setForm((f) => ({ ...f, pos: myPos }))
                  else locateMe((p) => setForm((f) => ({ ...f, pos: p })))
                }}
              >
                {geoState === 'loading' ? '📍 取得中…' : '📍 現在地を使う'}
              </button>
              <button type="button" className="use-mypos pick-on-map" onClick={startPickOnMap}>
                🗺️ 地図で選ぶ
              </button>
              {form.pos ? (
                <span className="pos-ok">✓ 場所を指定しました（地図をタップすると変えられます）</span>
              ) : (
                <span className="pos-none">
                  {geoError || '「現在地を使う」か、地図をタップして場所を選んでください'}
                </span>
              )}
            </div>
          </div>
          <label className="form-check">
            <input
              type="checkbox"
              checked={form.isPublic}
              onChange={(e) => setForm((f) => ({ ...f, isPublic: e.target.checked }))}
            />
            地図に正確な場所を表示する（公開）
          </label>
          {!form.isPublic && (
            <p className="form-note">非公開：一覧には出ますが、地図にピンは表示されません。</p>
          )}
          {formMissing.length > 0 && (
            <p className={`form-todo${form.tried ? ' form-todo-alert' : ''}`} role="status">
              あと：{formMissing.map((k) => FIELD_LABEL[k]).join('・')} を入れてください
            </p>
          )}
          <div className="form-actions">
            <button
              className={`submit-button${formMissing.length ? ' submit-waiting' : ''}`}
              onClick={submitForm}
            >
              投稿する
            </button>
          </div>
        </div>
      )}

      {emgForm && (
        <div className="form-panel emg-panel" role="dialog" aria-label="非常時モードの切り替え">
          <p className="panel-title">
            {isEmergency ? '🚨 非常時モード（いま非常時）' : '🚨 非常時モードにする'}
          </p>
          <div className="form-row">
            <label htmlFor="emg-hazard">災害</label>
            <select
              id="emg-hazard"
              value={emgForm.hazard}
              onChange={(e) => setEmgForm((f) => ({ ...f, hazard: e.target.value }))}
            >
              {EMERGENCY_HAZARDS.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </div>
          {LEVELED_HAZARDS.includes(emgForm.hazard) && (
            <div className="form-row">
              <label htmlFor="emg-level">レベル</label>
              <select
                id="emg-level"
                value={emgForm.level}
                onChange={(e) => setEmgForm((f) => ({ ...f, level: e.target.value }))}
              >
                <option value="">（出していない）</option>
                {Object.keys(LEVELS).map((lv) => (
                  <option key={lv} value={lv}>
                    {levelLabel(Number(lv), emgForm.hazard)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="form-row">
            <label htmlFor="emg-title">見出し</label>
            <input
              id="emg-title"
              value={emgForm.title}
              placeholder="例：名古屋市 大雨（12月5日）"
              onChange={(e) => setEmgForm((f) => ({ ...f, title: e.target.value }))}
            />
          </div>
          <div className="form-row">
            <label htmlFor="emg-message">お知らせ</label>
            <input
              id="emg-message"
              value={emgForm.message}
              placeholder="例：川に近づかないでください"
              onChange={(e) => setEmgForm((f) => ({ ...f, message: e.target.value }))}
            />
          </div>
          {isEmergency && emergency.source === 'auto' && (
            <p className="form-note form-auto">
              いまは気象庁の発表で、自動的に非常時になっています。ここで「更新する」を押すと、デスクの手動に切り替わり、帯は自動で書き換わらなくなります。
            </p>
          )}
          <p className="form-note">
            レベルは気象庁・自治体が発表したものをそのまま写してください。このボードから独自の警報や予報は出しません。非常時のあいだの投稿は、この事象に自動で紐づきます。
          </p>
          <div className="form-actions emg-actions">
            {isEmergency && (
              <button
                className={`emg-off${emgForm.confirmOff ? ' emg-off-confirm' : ''}`}
                onClick={() =>
                  emgForm.confirmOff
                    ? applyEmergency({ on: false })
                    : setEmgForm((f) => ({ ...f, confirmOff: true }))
                }
              >
                {emgForm.confirmOff ? 'もう一度押すと平時に戻します' : '平時に戻す'}
              </button>
            )}
            <button className="emg-cancel" onClick={() => setEmgForm(null)}>
              閉じる
            </button>
            <button className="emg-cancel" onClick={openEvacPanel}>
              🏛️ 避難情報を載せる
            </button>
            {!db.isLive && (
              <button className="emg-cancel" onClick={showMaxDemo}>
                🧪 最大警戒を見る
              </button>
            )}
            {!db.isLive && !isEmergency && (
              <button className="emg-cancel" onClick={simulateAuto}>
                🧪 自動切り替えを試す
              </button>
            )}
            <button
              className="submit-button"
              onClick={() => applyEmergency({ on: true, ...emgForm })}
            >
              {isEmergency ? '更新する' : '非常時にする'}
            </button>
          </div>
        </div>
      )}

      {evacForm && (
        <div className="form-panel emg-panel" role="dialog" aria-label="市町村の避難情報を載せる">
          <p className="panel-title">🏛️ 市町村の避難情報を載せる</p>
          <div className="form-row">
            <label htmlFor="evac-pref">県</label>
            <select
              id="evac-pref"
              value={evacForm.pref}
              onChange={(e) => setEvacForm((f) => ({ ...f, pref: e.target.value }))}
            >
              {EVAC_PREFS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div className="form-row">
            <label htmlFor="evac-city">市町村</label>
            <input
              id="evac-city"
              value={evacForm.city}
              maxLength={40}
              placeholder="例：豊田市"
              onChange={(e) => setEvacForm((f) => ({ ...f, city: e.target.value }))}
            />
          </div>
          <div className="form-row">
            <label htmlFor="evac-level">段階</label>
            <select
              id="evac-level"
              value={evacForm.level}
              onChange={(e) => setEvacForm((f) => ({ ...f, level: e.target.value }))}
            >
              {Object.entries(EVAC_LEVELS).map(([lv, name]) => (
                <option key={lv} value={lv}>
                  レベル{lv} {name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-row">
            <label htmlFor="evac-areas">対象の地区</label>
            <input
              id="evac-areas"
              value={evacForm.areas}
              placeholder="例：足助地区、旭地区（空なら市町村全体）"
              onChange={(e) => setEvacForm((f) => ({ ...f, areas: e.target.value }))}
            />
          </div>
          <div className="form-row">
            <label htmlFor="evac-url">発表のページ</label>
            <input
              id="evac-url"
              type="url"
              value={evacForm.url}
              placeholder="確かめた市町村のページのURL（なくてもよい）"
              onChange={(e) => setEvacForm((f) => ({ ...f, url: e.target.value }))}
            />
          </div>
          <p className="form-note">
            市町村の発表（ホームページ・防災メール・Lアラートなど）を確かめてから載せてください。同じ市町村は上書きされます。載せても非常時モードには自動で入りません。
          </p>
          {evacForm.error && <p className="form-note evac-error">{evacForm.error}</p>}
          {activeEvac.length > 0 && (
            <ul className="evac-list" aria-label="載せている避難情報">
              {activeEvac.map((a) => (
                <li key={a.key}>
                  <span
                    className="official-chip"
                    style={{ background: officialColor(a).bg, color: officialColor(a).fg }}
                  >
                    {officialLabel(a)}
                  </span>
                  <span className="evac-where">{officialWhere(a)}</span>
                  <button className="emg-cancel evac-clear" onClick={() => clearEvac(a.key)}>
                    解除された
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="form-actions emg-actions">
            <button className="emg-cancel" onClick={() => setEvacForm(null)}>
              閉じる
            </button>
            <button className="submit-button" onClick={submitEvac}>
              載せる
            </button>
          </div>
        </div>
      )}

      {roadOpen && (
        <div className="form-panel road-panel" role="dialog" aria-label="道路の案内">
          <p className="panel-title">🛣️ 道路の案内</p>
          {ROAD_LINKS.map((r) => (
            <a key={r.key} className="road-link" href={r.url} target="_blank" rel="noopener noreferrer">
              <span className="road-label">
                {r.emoji} {r.label} ↗
              </span>
              <span className="road-note">{r.note}</span>
            </a>
          ))}
          <p className="form-note form-warn">
            記録がない道＝通れない道ではありません。記録がある道も、今通れるとは限りません。現地の通行止め・案内に従ってください。
          </p>
          <div className="form-actions">
            <button className="emg-cancel" onClick={() => setRoadOpen(false)}>
              閉じる
            </button>
          </div>
        </div>
      )}

      {/* 現在地・投稿は右下に固定（スクロールしても常に届く） */}
      <div className="fab-stack" ref={fabRef} style={{ bottom: 18 + fabRaise }}>
        {/* 投稿中はフォーム側の「現在地を使う」に任せて隠す（狭い画面の一覧ではCSSで非表示） */}
        {!form && (
          <button
            className={`fab fab-locate${geoState === 'ok' ? ' fab-locate-on' : ''}`}
            disabled={geoState === 'loading'}
            aria-label="現在地を表示する"
            onClick={goToMyPos}
          >
            {geoState === 'loading' ? '📍 取得中…' : '📍 現在地'}
          </button>
        )}
        <button
          className={`fab${form ? ' fab-close' : ''}`}
          aria-label={form ? '投稿をやめる' : '投稿する'}
          onClick={() =>
            setEmgForm(null) ||
            (form && formDirty && !window.confirm('書きかけの投稿を消しますか？')) ||
            setForm(
              form
                ? null
                : {
                    type: 'トイレ',
                    subtype: '',
                    brand: '',
                    name: '',
                    area: '',
                    text: '',
                    isPublic: true,
                    pos: null,
                    status: 'ok',
                  },
            )
          }
        >
          {form ? '✕ やめる' : '＋ 投稿'}
        </button>
      </div>
    </div>
  )
}
