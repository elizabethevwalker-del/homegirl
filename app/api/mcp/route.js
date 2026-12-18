import { ready, slotFor } from '../../../lib/google'
import { json, sameSite, signedIn } from '../../../lib/guard'
import { TOOLS } from '../../../lib/tools'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// One door for every mail and calendar action the dashboard takes.
export async function POST(request) {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  if (!sameSite(request)) return json({ error: 'bad_origin' }, 403)
  let body
  try {
    body = await request.json()
  } catch {
    return json({ code: 'bad_request' }, 400)
  }
  const where = slotFor(body?.srv)
  const run = where && Object.hasOwn(TOOLS[where.kind], body.tool) ? TOOLS[where.kind][body.tool] : null
  if (!run || !ready()) return json({ code: 'server_not_connected' }, 404)
  try {
    const input = body.input && typeof body.input === 'object' ? body.input : {}
    return json({ payload: await run(where.slot, input) })
  } catch (e) {
    const code = /^[a-z_]+$/.test(e?.code || '') ? e.code : 'google_down'
    return json({ code }, code === 'server_not_connected' ? 404 : code === 'bad_request' ? 400 : 502)
  }
}
