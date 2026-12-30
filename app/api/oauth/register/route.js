import { json } from '../../../../lib/guard'
import { registerClient } from '../../../../lib/oauth'
import { countToday, hasStore } from '../../../../lib/store'

export const dynamic = 'force-dynamic'

// An assistant introduces itself here. This grants nothing until she says Allow.
export async function POST(request) {
  if (!hasStore()) return json({ error: 'not_ready' }, 503)
  if ((await countToday('dcr')) > 200) return json({ error: 'daily_limit' }, 429)
  let body
  try {
    const raw = await request.text()
    if (raw.length > 8000) return json({ error: 'invalid_client_metadata' }, 400)
    body = JSON.parse(raw)
  } catch {
    return json({ error: 'invalid_client_metadata' }, 400)
  }
  const c = await registerClient(body || {})
  if (!c) return json({ error: 'invalid_redirect_uri' }, 400)
  return json({ client_id: c.client_id, client_name: c.client_name, redirect_uris: c.redirect_uris, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }, 201)
}
