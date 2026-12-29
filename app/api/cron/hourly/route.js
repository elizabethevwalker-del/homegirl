import { ready } from '../../../../lib/google'
import { json } from '../../../../lib/guard'
import { hasStore, takeLock } from '../../../../lib/store'
import { flightSync } from '../../../../lib/travel'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// The work-day refresh (see vercel.json). No login because it gives nothing back and
// runs at most once every 10 minutes, whoever calls it.
export async function GET() {
  if (!hasStore() || !ready()) return json({ ok: false })
  if (!(await takeLock('hourly', 600))) return json({ ok: true, ran: false })
  try {
    const out = await flightSync()
    if (!out.ok) console.error('homegirl hourly check:', out.why)
    return json({ ok: out.ok, ran: true })
  } catch (e) {
    console.error('homegirl hourly check failed:', e?.code || e?.message || 'unknown')
    return json({ ok: false, ran: true })
  }
}
