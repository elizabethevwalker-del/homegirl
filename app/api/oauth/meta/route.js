import { json, originOf } from '../../../../lib/guard'
import { SCOPES } from '../../../../lib/oauth'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  const base = originOf(request)
  if (new URL(request.url).searchParams.get('doc') === 'resource') {
    return json({ resource: base + '/mcp', authorization_servers: [base], scopes_supported: Object.keys(SCOPES), bearer_methods_supported: ['header'], resource_name: 'Homegirl' })
  }
  return json({
    issuer: base,
    authorization_endpoint: base + '/oauth/authorize',
    token_endpoint: base + '/api/oauth/token',
    registration_endpoint: base + '/api/oauth/register',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: Object.keys(SCOPES),
  })
}
