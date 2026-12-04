import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import Login from './Login.jsx'
import { isLive, supabase } from './db.js'
import './App.css'

// 本番（Supabase 設定あり）ならログインを必須にする。
// 未設定のときは今までどおりダミーデータのお試しモードで動かす。
function Root() {
  const [session, setSession] = useState(null)
  const [checking, setChecking] = useState(isLive)

  useEffect(() => {
    if (!isLive) return
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setChecking(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  if (!isLive) return <App />
  if (checking) return <div className="boot">読み込み中…</div>
  if (!session) return <Login />
  return <App session={session} />
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
