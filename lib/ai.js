// Homegirl's brain. Calls Claude through Vercel AI Gateway, signed with the project's own
// identity, so there is no API key to store anywhere.
import { getVercelOidcToken } from '@vercel/oidc'
import { hasStore } from './store'

const dev = process.env.NODE_ENV !== 'production'
const BASE = (dev && process.env.AI_BASE) || 'https://ai-gateway.vercel.sh'

// Background jobs (email summaries, to-do checks) use the small, cheap model.
// Questions she types herself get the stronger one.
export const MODELS = {
  quick: process.env.HOMEGIRL_MODEL_QUICK || 'anthropic/claude-haiku-5.5',
  default: process.env.HOMEGIRL_MODEL || 'anthropic/claude-haiku-5.5',
  ask: process.env.HOMEGIRL_MODEL_ASK || 'anthropic/claude-sonnet-5',
}
export const DAILY_LIMIT = Number(process.env.HOMEGIRL_AI_DAILY) || 300

export class AiError extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

// On Vercel the project's identity token rides along with each request. Vercel's helper knows
// where to find it; the plain header and env var are fallbacks.
async function gatewayToken(request) {
  if (process.env.AI_GATEWAY_API_KEY) return process.env.AI_GATEWAY_API_KEY
  try {
    const t = await getVercelOidcToken()
    if (t) return t
  } catch {}
  return request.headers.get('x-vercel-oidc-token') || process.env.VERCEL_OIDC_TOKEN || ''
}

const NAME = /^[a-zA-Z0-9_-]{1,64}$/

export async function think(request, body) {
  const token = await gatewayToken(request)
  if (!token) {
    console.error('homegirl ai: no project identity token on this request')
    throw new AiError('ai_off')
  }
  const model = MODELS[body.tier] || MODELS.default
  if (!Array.isArray(body.messages) || !body.messages.length || body.messages.length > 40) throw new AiError('bad_request')
  const tools = Array.isArray(body.tools)
    ? body.tools
        .filter((t) => t && NAME.test(t.name || ''))
        .slice(0, 12)
        .map((t) => ({ name: t.name, description: String(t.description || '').slice(0, 1000), input_schema: t.input_schema || { type: 'object', properties: {} } }))
    : []
  const ask = (extra) =>
    fetch(BASE + '/v1/messages', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: body.max_tokens || 2500, messages: body.messages, ...(tools.length ? { tools } : {}), ...extra }),
      cache: 'no-store',
    })
  // Server jobs may ask for an answer without the model's private thinking; if the gateway refuses that setting, ask the plain way.
  const forced = body.tool_choice && tools.length ? { tool_choice: body.tool_choice } : {}
  let res = await ask({ ...forced, ...(body.thinking ? { thinking: body.thinking } : {}) })
  if (res.status === 400 && body.thinking) {
    console.error('homegirl ai: gateway refused the first form', (await res.text().catch(() => '')).slice(0, 300))
    res = await ask(forced)
  }
  if (!res.ok) {
    console.error('homegirl ai: gateway answered', res.status, (await res.text().catch(() => '')).slice(0, 300))
    // 401, 402 and 403 all mean the gateway is not switched on for this account yet
    throw new AiError(res.status === 429 ? 'rate_limited' : [401, 402, 403].includes(res.status) ? 'ai_off' : 'ai_down')
  }
  const out = await res.json()
  return { content: out.content || [], stop_reason: out.stop_reason || 'end_turn' }
}

export const canCount = () => hasStore()
