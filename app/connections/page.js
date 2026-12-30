import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { signedIn } from '../../lib/guard'
import { listGrants } from '../../lib/oauth'
import { approvals, history } from '../../lib/records'
import { hasStore } from '../../lib/store'
import '../login.css'

export const dynamic = 'force-dynamic'

const when = (t) => new Date(t).toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const card = { marginBottom: 14, textAlign: 'left' }
const Act = ({ act, label, ...hidden }) => (
  <form method="post" action="/api/connections" style={{ display: 'inline' }}>
    <input type="hidden" name="act" value={act} />
    {Object.entries(hidden).map(([k, v]) => (
      <input key={k} type="hidden" name={k} value={v} />
    ))}
    <button>{label}</button>
  </form>
)

export default async function Connections() {
  if (!(await signedIn())) redirect('/login?next=/connections')
  if (!hasStore()) return <main className="door"><div><div className="card">Storage is not connected.</div></div></main>
  const h = await headers()
  const address = 'https://' + h.get('host') + '/mcp'
  const [grants, asks, log] = await Promise.all([listGrants(), approvals(null), history({ scopes: ['homegirl.read', 'homegirl.money'] }, { limit: 30 })])
  const pending = asks.filter((a) => a.state === 'pending')
  return (
    <main className="door" style={{ alignItems: 'flex-start', overflowY: 'auto' }}>
      <div style={{ maxWidth: 560 }}>
        <div className="card" style={card}>
          <h1>Connections</h1>
          <p>Server address for your assistants:</p>
          <p style={{ userSelect: 'all', wordBreak: 'break-all' }}><b>{address}</b></p>
          <p style={{ marginTop: 8 }}><a href="/">Back to Homegirl</a></p>
        </div>
        <div className="card" style={card}>
          <h2>Needs your OK ({pending.length})</h2>
          {pending.map((a) => (
            <div key={a.ref} style={{ marginTop: 10 }}>
              <p><b>{a.action.replace('_', ' ')}</b>: {a.summary}</p>
              <p>{a.by} · {when(a.at)}</p>
              <Act act="approve" item={a.ref} label="Approve" />{' '}
              <Act act="decline" item={a.ref} label="Decline" />
            </div>
          ))}
          {!pending.length && <p>Nothing waiting.</p>}
        </div>
        <div className="card" style={card}>
          <h2>Who has access</h2>
          {grants.map((g) => (
            <div key={g.id} style={{ marginTop: 10 }}>
              <p><b>{g.name}</b> ({g.via})</p>
              <p>{g.scopes.filter((s) => s !== 'homegirl.money').map((s) => s.replace('homegirl.', '')).join(', ')} · {g.seen ? 'last used ' + when(g.seen) : 'not used yet'}</p>
              <Act act="revoke" id={g.id} label="Switch off" />
            </div>
          ))}
          {!grants.length && <p>No assistants connected yet.</p>}
          <form method="post" action="/api/connections" style={{ marginTop: 14 }}>
            <input type="hidden" name="act" value="key" />
            <label>Access key for a tool that cannot sign in<input name="name" placeholder="Name it, e.g. Solara" required /></label>
            <label><input type="checkbox" name="write" style={{ width: 18, height: 18, margin: '0 8px 0 0', padding: 0, verticalAlign: 'middle' }} /> Allow it to update</label>
            <button>Make a key</button>
          </form>
        </div>
        <div className="card" style={card}>
          <h2>Recent changes</h2>
          {log.entries.map((e, i) => (
            <p key={i} style={{ marginTop: 8 }}>
              <b>{e.actor}</b> {e.op} {e.after?.store || e.after?.title || e.after?.name || e.path} · {when(e.at)}<br />
              {e.source}{e.after ? ' · ' + Object.keys(e.after).filter((k) => !k.startsWith('updated')).join(', ') : ''}
            </p>
          ))}
          {!log.entries.length && <p>No changes recorded yet.</p>}
        </div>
      </div>
    </main>
  )
}
