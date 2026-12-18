import { SLOTS, disconnect, ready } from '../../../../lib/google'
import { json, sameSite, signedIn } from '../../../../lib/guard'

export const dynamic = 'force-dynamic'

export async function POST(request) {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  if (!sameSite(request)) return json({ error: 'bad_origin' }, 403)
  let slot = ''
  try {
    slot = (await request.json()).slot
  } catch {}
  if (!SLOTS[slot] || !ready()) return json({ error: 'bad_request' }, 400)
  try {
    await disconnect(slot)
    return json({ ok: true })
  } catch {
    return json({ error: 'store_down' }, 502)
  }
}
