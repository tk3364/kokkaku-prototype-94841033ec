import { useState } from 'react'
import { supabase } from './db.js'

// 招待制のログイン画面。メールにリンクが届き、それを押すと入れる（パスワードなし）
export default function Login() {
  const [email, setEmail] = useState('')
  const [state, setState] = useState('idle') // idle | sending | sent | error
  const [message, setMessage] = useState('')

  async function send(e) {
    e.preventDefault()
    const addr = email.trim()
    if (!addr) return
    setState('sending')
    const { error } = await supabase.auth.signInWithOtp({
      email: addr,
      options: { emailRedirectTo: window.location.origin + window.location.pathname },
    })
    if (error) {
      setState('error')
      setMessage('送信できませんでした。アドレスをご確認ください。')
    } else {
      setState('sent')
    }
  }

  return (
    <div className="login">
      <div className="login-box">
        <h1 className="login-title">ご近所情報ボード</h1>
        <p className="login-lead">
          招待された方のみご利用いただけます。
          <br />
          メールアドレスを入れると、ログイン用のリンクが届きます。
        </p>

        {state === 'sent' ? (
          <div className="login-sent">
            <p className="login-sent-main">📬 メールを送りました</p>
            <p className="login-sent-sub">
              {email} 宛のリンクを押すと開きます。
              <br />
              届かないときは迷惑メールもご確認ください。
            </p>
            <button className="login-retry" onClick={() => setState('idle')}>
              別のアドレスで送り直す
            </button>
          </div>
        ) : (
          <form className="login-form" onSubmit={send}>
            <input
              type="email"
              value={email}
              placeholder="you@example.com"
              autoComplete="email"
              required
              onChange={(e) => setEmail(e.target.value)}
            />
            <button type="submit" disabled={state === 'sending' || !email.trim()}>
              {state === 'sending' ? '送信中…' : 'ログインリンクを送る'}
            </button>
            {state === 'error' && <p className="login-error">{message}</p>}
          </form>
        )}

        <p className="login-note">
          招待されていないアドレスでもメールは届きますが、ログインしても内容は表示されません。
        </p>
      </div>
    </div>
  )
}
