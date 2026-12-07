// データの出し入れをここに集約する。
// 環境変数が未設定なら「お試しモード」としてメモリ上のダミーで動く（今までと同じ挙動）。
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isLive = Boolean(url && anonKey)
export const supabase = isLive ? createClient(url, anonKey) : null

// DB の列名（snake_case）を画面側の名前（camelCase）に直す
function toPost(row, comments) {
  return {
    id: row.id,
    type: row.type,
    subtype: row.subtype || null,
    reviewState: row.review_state || 'approved',
    incidentId: row.incident_id || null,
    mine: Boolean(row.created_by) && row.created_by === currentUserId,
    brand: row.brand || '',
    name: row.name,
    area: row.area || '',
    body: row.body,
    lat: row.lat,
    lng: row.lng,
    isPublic: row.is_public,
    status: row.status || 'ok',
    confirmCount: row.confirm_count || 0,
    lastConfirmedAt: row.last_confirmed_at ? Date.parse(row.last_confirmed_at) : null,
    changeCount: row.change_count || 0,
    lastChangedAt: row.last_changed_at ? Date.parse(row.last_changed_at) : null,
    reportCount: row.report_count || 0,
    createdAt: Date.parse(row.created_at),
    comments: comments || [],
  }
}

// 自分の投稿かどうかを見分けるために、ログイン中のユーザーIDを覚えておく
let currentUserId = null
export function setCurrentUser(id) {
  currentUserId = id || null
}

function toComment(row) {
  return { id: row.id, text: row.text, createdAt: Date.parse(row.created_at) }
}

export async function fetchPosts() {
  const [{ data: posts, error: e1 }, { data: comments, error: e2 }] = await Promise.all([
    supabase.from('posts').select('*'),
    supabase.from('comments').select('*').order('created_at', { ascending: true }),
  ])
  if (e1) throw e1
  if (e2) throw e2
  const byPost = new Map()
  for (const c of comments || []) {
    if (!byPost.has(c.post_id)) byPost.set(c.post_id, [])
    byPost.get(c.post_id).push(toComment(c))
  }
  return (posts || []).map((p) => toPost(p, byPost.get(p.id)))
}

// 誰かの投稿・書き込みを受け取ったら onChange を呼ぶ
export function subscribe(onChange) {
  const ch = supabase
    .channel('board')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'comments' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'app_state' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'official_alerts' }, onChange)
    .subscribe()
  return () => supabase.removeChannel(ch)
}

// この端末のユーザーが5分以内に操作した項目（`postId:kind` -> 時刻）
export async function fetchMyCooldowns() {
  const { data, error } = await supabase.rpc('my_recent_actions')
  if (error) throw error
  const map = {}
  for (const a of data || []) map[`${a.post_id}:${a.kind}`] = Date.parse(a.created_at)
  return map
}

// ログイン中のアカウントが招待されているか
export async function checkMember() {
  const { data, error } = await supabase.rpc('is_member')
  if (error) throw error
  return Boolean(data)
}

export async function createPost(p) {
  const { data, error } = await supabase.rpc('create_post', {
    p_type: p.type,
    p_subtype: p.subtype || null,
    p_brand: p.brand,
    p_name: p.name,
    p_area: p.area,
    p_body: p.body,
    p_lat: p.lat,
    p_lng: p.lng,
    p_is_public: p.isPublic,
    p_status: p.status,
  })
  if (error) throw error
  return data // 投稿 id（統合された場合は既存の id）
}

// 自分の役割：member / reporter / desk / admin
export async function fetchMyRole() {
  const { data, error } = await supabase.rpc('my_role')
  if (error) throw error
  return data || 'member'
}

// 記者・デスクが、確認待ちの投稿を公開する（true）／しない（false）
export async function reviewPost(postId, approve) {
  const { error } = await supabase.rpc('review_post', { p_post: postId, p_approve: approve })
  if (error) throw error
}

export async function reactPost(postId, kind) {
  const { data, error } = await supabase.rpc('react_post', { p_post: postId, p_kind: kind })
  if (error) throw error
  return data // 'ok' | 'deleted'
}

export async function setPostStatus(postId, status) {
  const { error } = await supabase.rpc('set_post_status', { p_post: postId, p_status: status })
  if (error) throw error
}

export async function addComment(postId, text) {
  const { error } = await supabase.rpc('add_comment', { p_post: postId, p_text: text })
  if (error) throw error
}

// 非常時モードの今の状態（1行だけの表）。003 を流していなければ平時として扱う
export async function fetchAppState() {
  const { data, error } = await supabase.from('app_state').select('*').eq('id', 1).maybeSingle()
  if (error || !data) return null
  return {
    mode: data.mode,
    hazard: data.hazard || '',
    level: data.level ?? null,
    title: data.title || '',
    message: data.message || '',
    incidentId: data.incident_id || null,
    source: data.source || 'manual', // auto＝気象庁の発表で自動的に入った
    updatedAt: data.updated_at ? Date.parse(data.updated_at) : null,
  }
}

// 気象庁の発表（004 を流していなければ空）
export async function fetchOfficialAlerts() {
  const { data, error } = await supabase.from('official_alerts').select('*')
  if (error) return []
  return (data || []).map((r) => ({
    key: r.key,
    category: r.category,
    hazard: r.hazard,
    prefName: r.pref_name || '',
    level: r.level || 0,
    label: r.label || '',
    areas: r.areas || [],
    headline: r.headline || '',
    active: r.active,
    reportTime: Date.parse(r.report_time),
    url: r.url || '',
    sourceName: r.source_name || '',
  }))
}

// デスクが市町村の避難情報を載せる（同じ市町村は上書き）
export async function addEvacuation({ pref, city, level, areas, url }) {
  const { data, error } = await supabase.rpc('add_evacuation', {
    p_pref: pref,
    p_city: city,
    p_level: Number(level),
    p_areas: areas || '',
    p_url: url || '',
  })
  if (error) throw error
  return data
}

// 解除された避難情報を欄から外す
export async function clearEvacuation(key) {
  const { error } = await supabase.rpc('clear_evacuation', { p_key: key })
  if (error) throw error
}

// 事象の一覧（新しい順）
export async function fetchIncidents() {
  const { data, error } = await supabase
    .from('incidents')
    .select('*')
    .order('started_at', { ascending: false })
  if (error) return []
  return (data || []).map((r) => ({
    id: r.id,
    name: r.name,
    hazard: r.hazard,
    area: r.area || '',
    status: r.status,
    startedAt: Date.parse(r.started_at),
  }))
}

// デスク・管理者が非常時モードを切り替える。on=true で事象を立てる（または更新）、false で閉じる
export async function setEmergency({ on, hazard, level, title, message, area }) {
  const { data, error } = await supabase.rpc('set_emergency', {
    p_on: on,
    p_hazard: hazard || '',
    p_level: level || null,
    p_title: title || '',
    p_message: message || '',
    p_area: area || '',
  })
  if (error) throw error
  return data
}

// エラーを日本語にする
export function errorMessage(err) {
  const m = String(err?.message || err)
  if (m.includes('cooldown')) return '同じ項目の操作は5分に1回です'
  if (m.includes('not_a_member')) return 'このアカウントは招待されていません'
  if (m.includes('empty_text')) return '内容が空です'
  if (m.includes('bad_subtype')) return '種類を選んでください'
  if (m.includes('bad_evac')) return '県・市町村・段階を入れてください'
  if (m.includes('not_desk')) return 'この操作はデスク・管理者だけができます'
  if (m.includes('not_staff')) return 'この操作は記者・デスクだけができます'
  return '通信に失敗しました。もう一度お試しください'
}
