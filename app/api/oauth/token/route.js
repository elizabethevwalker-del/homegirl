import { json } from '../../../../lib/guard'
import { exchange } from '../../../../lib/oauth'
import { hasStore } from '../../../../lib/store'

export const dynamic = 'force-dynamic'

export async function POST(request) {
  if (!hasStore()) return json({ error: 'not_ready' }, 503)
  const form = Object.fromEntries(new URLSearchParams(await request.text()))
  const { status, body } = await exchange(form)
  return json(body, status)
}
