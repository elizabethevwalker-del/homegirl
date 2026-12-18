import { SLOTS, configured, connections } from '../../../../lib/google'
import { json, signedIn } from '../../../../lib/guard'
import { hasStore } from '../../../../lib/store'

export const dynamic = 'force-dynamic'

export async function GET() {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  const slots = Object.entries(SLOTS).map(([id, s]) => ({ id, label: s.label, mail: s.mail, cal: s.cal, email: null }))
  if (!configured() || !hasStore()) return json({ configured: configured(), storage: hasStore(), slots })
  try {
    const live = await connections()
    for (const s of slots) s.email = live[s.id]?.email || null
    return json({ configured: true, storage: true, slots })
  } catch {
    return json({ error: 'store_down' }, 502)
  }
}
