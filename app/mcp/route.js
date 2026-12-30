import { json, originOf } from '../../lib/guard'
import { handle } from '../../lib/mcp'
import { whoIs } from '../../lib/oauth'
import { countToday, hasStore } from '../../lib/store'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const challenge = (request) =>
  new Response(JSON.stringify({ error: 'unauthorized' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'WWW-Authenticate': 'Bearer resource_metadata="' + originOf(request) + '/.well-known/oauth-protected-resource", scope="homegirl.read homegirl.write"' },
  })

export async function POST(request) {
  if (!hasStore()) return json({ error: 'not_ready' }, 503)
  const who = await whoIs(request)
  if (!who) return challenge(request)
  if ((await countToday('mcp-' + who.id)) > 3000) return json({ error: 'daily_limit' }, 429)
  let msg
  try {
    const raw = await request.text()
    if (raw.length > 100_000) return json({ error: 'too_long' }, 413)
    msg = JSON.parse(raw)
  } catch {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400)
  }
  const out = await handle({ ...who, base: originOf(request) }, msg)
  return out ? json(out) : new Response(null, { status: 202 })
}

// No server-pushed stream: assistants ask, Homegirl answers.
export async function GET(request) {
  if (!(await whoIs(request).catch(() => null))) return challenge(request)
  return new Response(null, { status: 405, headers: { Allow: 'POST' } })
}
