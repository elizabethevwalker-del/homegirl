import { AiError, DAILY_LIMIT, think } from '../../../lib/ai'
import { json, sameSite, signedIn } from '../../../lib/guard'
import { countToday, hasStore } from '../../../lib/store'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function POST(request) {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  if (!sameSite(request)) return json({ error: 'bad_origin' }, 403)
  let body
  try {
    const text = await request.text()
    if (text.length > 600_000) return json({ code: 'too_big' }, 413)
    body = JSON.parse(text)
  } catch {
    return json({ code: 'bad_request' }, 400)
  }
  try {
    if (hasStore() && (await countToday('ai')) > DAILY_LIMIT) return json({ code: 'rate_limited' }, 429)
    return json(await think(request, body))
  } catch (e) {
    const code = e instanceof AiError ? e.code : 'ai_down'
    return json({ code }, code === 'rate_limited' ? 429 : code === 'bad_request' ? 400 : code === 'ai_off' ? 503 : 502)
  }
}
