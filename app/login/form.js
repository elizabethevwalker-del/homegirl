'use client'
import { useState } from 'react'

const SAY = {
  wrong: "That's not it. Try again.",
  locked: 'Too many tries. Give it 15 minutes.',
  not_set_up: 'No password is set in Vercel yet.',
}

export default function LoginForm() {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function submit(e) {
    e.preventDefault()
    const password = new FormData(e.currentTarget).get('password')
    if (!password) return
    setBusy(true)
    setMsg('')
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      if (res.ok) {
        // replace() keeps the Home Screen app in its own window
        // Only ever back to one of our own two screens, never to another site.
        const next = new URLSearchParams(window.location.search).get('next') || ''
        window.location.replace(next.startsWith('/oauth/authorize?') || next === '/connections' ? next : '/')
        return
      }
      const body = await res.json().catch(() => ({}))
      setMsg(SAY[body.error] || "That didn't work. Try once more.")
    } catch {
      setMsg("Can't reach Homegirl. Check your connection.")
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <input type="text" name="username" autoComplete="username" defaultValue="homegirl" hidden readOnly />
      <label>
        Password
        <input type="password" name="password" autoComplete="current-password" required autoFocus />
      </label>
      <button disabled={busy}>{busy ? 'Opening...' : 'Let me in'}</button>
      <div className="msg" role="status">{msg}</div>
    </form>
  )
}
