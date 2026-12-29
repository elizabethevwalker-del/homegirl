import { ready } from '../../../../lib/google'
import { json } from '../../../../lib/guard'
import { dropLock, hasStore, takeLock } from '../../../../lib/store'
import { travelCheck } from '../../../../lib/travel'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

// Runs every morning from Vercel's scheduler (see vercel.json), before she opens the app.
// It needs no login because it gives nothing back and can only run once in 20 hours, whoever calls it.
export async function GET(request) {
  if (!hasStore() || !ready()) return json({ ok: false })
  if (!(await takeLock('daily-2', 20 * 3600))) return json({ ok: true, ran: false })
  try {
    const out = await travelCheck(request)
    if (!out.ok) console.error('homegirl morning check:', out.why)
    if (!out.ok) { await dropLock('daily-2'); await takeLock('daily-2', 60) }
    return json({ ok: out.ok, ran: true, trips: out.trips, changed: out.changed, why: out.why })
  } catch (e) {
    console.error('homegirl morning check failed:', e?.code || e?.message || 'unknown')
    await dropLock('daily-2').catch(() => {})
    await takeLock('daily-2', 60).catch(() => {})
    return json({ ok: false, ran: true })
  }
}
