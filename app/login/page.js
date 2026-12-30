import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { COOKIE, passwordSet, validToken } from '../../lib/session'
import LoginForm from './form'

export const dynamic = 'force-dynamic'

export default async function Login({ searchParams }) {
  const next = String((await searchParams).next || '')
  if (await validToken((await cookies()).get(COOKIE)?.value)) redirect(next.startsWith('/oauth/authorize?') || next === '/connections' ? next : '/')
  return (
    <main className="door">
      <div>
        <div className="card">
          <img className="charm" src="/img/charm.webp" alt="" />
          <img className="logo" src="/img/logo.webp" alt="Homegirl" />
          <h1>Hey, you.</h1>
          {passwordSet() ? (
            <LoginForm />
          ) : (
            <p style={{ marginTop: 10 }}>
              Almost there. Add a HOMEGIRL_PASSWORD (8 or more characters) in Vercel under Settings, Environment
              Variables, then redeploy. Until then the door stays locked.
            </p>
          )}
        </div>
        <img className="fear" src="/img/fear1.webp" alt="Fear is a liar" />
      </div>
    </main>
  )
}
