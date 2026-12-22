import { ready } from '../../../../lib/google'
import { json, sameSite, signedIn } from '../../../../lib/guard'
import { hasStore, takeLock } from '../../../../lib/store'
import { travelCheck } from '../../../../lib/travel'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// "Check now" on the Travel page. Same check as the morning one, at most every 5 minutes.
export async function POST(request) {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  if (!sameSite(request)) return json({ error: 'bad_origin' }, 403)
  if (!hasStore() || !ready()) return json({ code: 'not_ready' }, 503)
  if (!(await takeLock('travelnow', 300))) return json({ code: 'just_ran' }, 429)
  try {
    const out = await travelCheck(request)
    return out.ok ? json({ ok: true, changed: out.changed }) : json({ code: out.why }, 502)
  } catch (e) {
    console.error('homegirl travel check failed:', e?.code || e?.message || 'unknown')
    return json({ code: e?.code || 'failed' }, 502)
  }
}
