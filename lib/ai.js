// Homegirl's brain. Calls Claude through Vercel AI Gateway, signed with the project's own
// identity, so there is no API key to store anywhere.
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

const NAME = /^[a-zA-Z0-9_-]{1,64}$/

export async function think(request, body) {
  const token = request.headers.get('x-vercel-oidc-token') || process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN
  if (!token) throw new AiError('ai_off')
  const model = MODELS[body.tier] || MODELS.default
  if (!Array.isArray(body.messages) || !body.messages.length || body.messages.length > 40) throw new AiError('bad_request')
  const tools = Array.isArray(body.tools)
    ? body.tools
        .filter((t) => t && NAME.test(t.name || ''))
        .slice(0, 12)
        .map((t) => ({ name: t.name, description: String(t.description || '').slice(0, 1000), input_schema: t.input_schema || { type: 'object', properties: {} } }))
    : []
  const res = await fetch(BASE + '/v1/messages', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model, max_tokens: 2500, messages: body.messages, ...(tools.length ? { tools } : {}) }),
    cache: 'no-store',
  })
  if (!res.ok) {
    // 401, 402 and 403 all mean the gateway is not switched on for this account yet
    throw new AiError(res.status === 429 ? 'rate_limited' : [401, 402, 403].includes(res.status) ? 'ai_off' : 'ai_down')
  }
  const out = await res.json()
  return { content: out.content || [], stop_reason: out.stop_reason || 'end_turn' }
}

export const canCount = () => hasStore()
