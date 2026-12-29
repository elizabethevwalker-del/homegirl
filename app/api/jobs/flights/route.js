import { ready } from '../../../../lib/google'
import { json, sameSite, signedIn } from '../../../../lib/guard'
import { hasStore, takeLock } from '../../../../lib/store'
import { flightSync } from '../../../../lib/travel'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Called every time the page opens or comes back to the front. Calendars only, no model.
export async function POST(request) {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  if (!sameSite(request)) return json({ error: 'bad_origin' }, 403)
  if (!hasStore() || !ready()) return json({ code: 'not_ready' }, 503)
  if (!(await takeLock('flights', 20))) return json({ ok: true, ran: false })
  try {
    return json(await flightSync())
  } catch (e) {
    console.error('homegirl flight check failed:', e?.code || e?.message || 'unknown')
    return json({ code: 'failed' }, 502)
  }
}
