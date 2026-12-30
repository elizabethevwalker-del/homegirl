import { redirect } from 'next/navigation'
import { signedIn } from '../../../lib/guard'
import { SCOPES, getClient } from '../../../lib/oauth'
import '../../login.css'

export const dynamic = 'force-dynamic'

const KNOWN = ['chatgpt.com', 'claude.ai']

export default async function Authorize({ searchParams }) {
  const q = await searchParams
  if (!(await signedIn())) redirect('/login?next=' + encodeURIComponent('/oauth/authorize?' + new URLSearchParams(q)))
  const client = await getClient(q.client_id)
  const ok = client && client.redirect_uris.includes(q.redirect_uri) && q.response_type === 'code' && q.code_challenge_method === 'S256' && /^[\w-]{43}$/.test(q.code_challenge || '')
  const host = ok ? new URL(q.redirect_uri).hostname : ''
  return (
    <main className="door">
      <div>
        <div className="card">
          {!ok ? (
            <p>This connection request is not valid. Start again from your assistant.</p>
          ) : (
            <>
              <h1>Let {client.client_name} in?</h1>
              <p>
                Access goes to <b>{host}</b>.
              </p>
              {!KNOWN.includes(host) && <p style={{ marginTop: 8 }}>That is not ChatGPT or Claude. Only allow it if you started this yourself.</p>}
              <form method="post" action="/api/oauth/approve">
                {['client_id', 'redirect_uri', 'state', 'code_challenge'].map((k) => (
                  <input key={k} type="hidden" name={k} value={q[k] || ''} />
                ))}
                <input type="hidden" name="scope" value="homegirl.read" />
                <p style={{ marginTop: 10 }}>It can read your projects, to-dos, orders, trips and updates.</p>
                <p style={{ marginTop: 10, textAlign: 'left' }}>
                  <label>
                    <input type="checkbox" name="scope" value="homegirl.write" defaultChecked style={{ width: 18, height: 18, margin: '0 8px 0 0', padding: 0, verticalAlign: 'middle' }} /> {SCOPES['homegirl.write']}
                  </label>
                  <label>
                    <input type="checkbox" name="scope" value="homegirl.money" style={{ width: 18, height: 18, margin: '0 8px 0 0', padding: 0, verticalAlign: 'middle' }} /> {SCOPES['homegirl.money']}
                  </label>
                </p>
                <button name="answer" value="allow">Allow</button>
                <button name="answer" value="deny">No</button>
              </form>
            </>
          )}
        </div>
      </div>
    </main>
  )
}
