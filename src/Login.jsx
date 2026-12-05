import { useEffect, useState } from 'react'
import { supabase } from './db.js'

// 招待制のログイン。メールに届くリンクを開いて入る（いまの標準の文面はリンクだけ）。
// メールの文面を数字（コード）入りに変えたら、コード入力でも入れる。
// 会社のメールではセキュリティ機能がリンクを先に開いて無効にしてしまうことがあるため、
// 自前のメール送信（SMTP）を設定したら、文面をコードだけにする予定。
export default function Login() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState('email') // email | code
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  // メールのリンクから戻ってきてエラーになった場合は、理由を出してURLを掃除する
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1))
    if (hash.get('error')) {
      setMessage(
        'メールのリンクが使えませんでした（有効期限切れ、または使用済み）。もう一度メールを送って、届いたらすぐにリンクを開いてください。会社のメールでは使えないことがあるため、そのときは個人のアドレスでお試しください。',
      )
      history.replaceState(null, '', window.location.pathname)
    }
  }, [])

  async function sendCode(e) {
    e.preventDefault()
    const addr = email.trim()
    if (!addr) return
    setBusy(true)
    setMessage('')
    const { error } = await supabase.auth.signInWithOtp({
      email: addr,
      options: { emailRedirectTo: window.location.origin + window.location.pathname },
    })
    setBusy(false)
    if (error) {
      setMessage(
        error.status === 429
          ? '短い時間に何度も送ったため、少し待ってからもう一度お試しください。'
          : '送信できませんでした。アドレスをご確認ください。',
      )
      return
    }
    setStep('code')
  }

  async function verify(e) {
    e.preventDefault()
    const token = code.replace(/\D/g, '')
    if (token.length < 6) return
    setBusy(true)
    setMessage('')
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: 'email' })
    setBusy(false)
    if (error) {
      setMessage('コードが違うか、有効期限が切れています。もう一度コードを送ってください。')
    }
    // 成功するとログイン状態が変わり、自動で一覧に切り替わる
  }

  return (
    <div className="login">
      <div className="login-box">
        <h1 className="login-title">ご近所情報ボード</h1>

        {step === 'email' ? (
          <>
            <p className="login-lead">
              招待された方のみご利用いただけます。
              <br />
              メールアドレスを入れると、ログイン用のメールが届きます。
            </p>
            <form className="login-form" onSubmit={sendCode}>
              <input
                type="email"
                value={email}
                placeholder="you@example.com"
                autoComplete="email"
                required
                onChange={(e) => setEmail(e.target.value)}
              />
              <button type="submit" disabled={busy || !email.trim()}>
                {busy ? '送信中…' : 'ログイン用のメールを送る'}
              </button>
            </form>
          </>
        ) : (
          <>
            <p className="login-lead">
              <strong>{email}</strong> 宛に、ログイン用のメールを送りました。
              <br />
              メールの中のリンクを開くと、ログインできます。
            </p>
            <p className="login-note">
              メールに数字（コード）が書かれている場合は、ここに入力してもログインできます。
            </p>
            <form className="login-form" onSubmit={verify}>
              <input
                className="login-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={10}
                value={code}
                placeholder="123456"
                autoFocus
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
              <button type="submit" disabled={busy || code.length < 6}>
                {busy ? '確認中…' : 'ログイン'}
              </button>
            </form>
            <button
              className="login-retry"
              onClick={() => {
                setStep('email')
                setCode('')
                setMessage('')
              }}
            >
              アドレスを変える・メールを送り直す
            </button>
            <p className="login-note">届かないときは迷惑メールもご確認ください。リンクの有効期限は1時間です。</p>
          </>
        )}

        {message && <p className="login-error">{message}</p>}

        <p className="login-note">
          招待されていないアドレスでもメールは届きますが、ログインしても内容は表示されません。
        </p>
      </div>
    </div>
  )
}
