// Sign-in for her assistants. Each connection has its own scopes and can be switched off by itself.
// Only fingerprints of tokens are stored, and changing the Homegirl password ends every connection.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { redis } from './store'

export const SCOPES = {
  'homegirl.read': 'Read projects, to-dos, orders, trips and updates',
  'homegirl.write': 'Add and update them (never delete, buy, pay or send)',
  'homegirl.money': 'Read the Money page',
}
const HOUR = 3600
const REFRESH = 90 * 24 * HOUR
const KEY_LIFE = 180 * 24 * HOUR
const CLIENTS = 'hg:oauth:clients'
const GRANTS = 'hg:oauth:grants'

const sha = (s) => createHash('sha256').update(s).digest('hex')
const secret = (p) => p + randomBytes(32).toString('base64url')
const stamp = () => createHmac('sha256', String(process.env.HOMEGIRL_PASSWORD || '')).update('hg-grant').digest('hex').slice(0, 24)

const getJson = async (cmd) => {
  const [v] = await redis([cmd])
  return v ? JSON.parse(v) : null
}

export function goodRedirect(u) {
  try {
    const x = new URL(u)
    if (x.hash || x.username) return false
    return x.protocol === 'https:' || (x.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(x.hostname))
  } catch {
    return false
  }
}

export async function registerClient({ client_name, redirect_uris }) {
  if (!Array.isArray(redirect_uris) || !redirect_uris.length || redirect_uris.length > 10 || !redirect_uris.every((u) => typeof u === 'string' && u.length < 500 && goodRedirect(u))) return null
  const client = { client_id: secret('hgc_'), client_name: String(client_name || 'An assistant').replace(/[^\w .()-]/g, '').slice(0, 60) || 'An assistant', redirect_uris, at: new Date().toISOString() }
  await redis([['HSET', CLIENTS, client.client_id, JSON.stringify(client)]])
  return client
}
export const getClient = (id) => (typeof id === 'string' && id.startsWith('hgc_') ? getJson(['HGET', CLIENTS, id]) : null)

export async function makeCode(data) {
  const code = secret('hgcode_')
  await redis([['SET', 'hg:oauth:code:' + sha(code), JSON.stringify(data), 'EX', '300']])
  return code
}

async function newGrant(name, scopes, via) {
  const grant = { id: randomBytes(9).toString('base64url'), name, scopes, via, at: new Date().toISOString(), stamp: stamp() }
  await redis([['HSET', GRANTS, grant.id, JSON.stringify(grant)]])
  return grant
}

async function tokens(grant) {
  const access = secret('hgat_')
  const refresh = secret('hgrt_')
  await redis([
    ['SET', 'hg:oauth:at:' + sha(access), grant.id, 'EX', String(HOUR)],
    ['SET', 'hg:oauth:rt:' + sha(refresh), grant.id, 'EX', String(REFRESH)],
  ])
  return { access_token: access, token_type: 'Bearer', expires_in: HOUR, refresh_token: refresh, scope: grant.scopes.join(' ') }
}

const liveGrant = async (id) => {
  const g = id ? await getJson(['HGET', GRANTS, id]) : null
  return g && g.stamp === stamp() ? g : null
}

export async function exchange(form) {
  const bad = (error) => ({ status: 400, body: { error } })
  if (form.grant_type === 'authorization_code') {
    // GETDEL: a code works once, even if two requests race for it.
    const data = await getJson(['GETDEL', 'hg:oauth:code:' + sha(String(form.code || ''))])
    if (!data || data.client_id !== form.client_id || data.redirect_uri !== form.redirect_uri) return bad('invalid_grant')
    const given = Buffer.from(createHash('sha256').update(String(form.code_verifier || '')).digest('base64url'))
    const want = Buffer.from(String(data.code_challenge))
    if (given.length !== want.length || !timingSafeEqual(given, want)) return bad('invalid_grant')
    const client = await getClient(data.client_id)
    if (!client) return bad('invalid_client')
    return { status: 200, body: await tokens(await newGrant(client.client_name, data.scopes, new URL(data.redirect_uri).hostname)) }
  }
  if (form.grant_type === 'refresh_token') {
    const [id] = await redis([['GETDEL', 'hg:oauth:rt:' + sha(String(form.refresh_token || ''))]])
    const grant = await liveGrant(id)
    if (!grant) return bad('invalid_grant')
    return { status: 200, body: await tokens(grant) }
  }
  return bad('unsupported_grant_type')
}

// Who is calling? Returns the live connection for a bearer token, or null.
export async function whoIs(request) {
  const given = /^Bearer\s+(hg(?:at|key)_[\w-]{20,100})$/i.exec(request.headers.get('authorization') || '')?.[1]
  if (!given) return null
  const [id] = await redis([['GET', (given.startsWith('hgat_') ? 'hg:oauth:at:' : 'hg:oauth:key:') + sha(given)]])
  const grant = await liveGrant(id)
  if (!grant) return null
  redis([['SET', 'hg:oauth:seen:' + grant.id, new Date().toISOString(), 'EX', String(KEY_LIFE)]]).catch(() => {})
  return grant
}

export async function makeKey(name, scopes) {
  const key = secret('hgkey_')
  const grant = await newGrant(name, scopes, 'access key')
  await redis([['SET', 'hg:oauth:key:' + sha(key), grant.id, 'EX', String(KEY_LIFE)]])
  return key
}

export async function listGrants() {
  const [flat] = await redis([['HGETALL', GRANTS]])
  const out = []
  for (let i = 1; i < (flat || []).length; i += 2) {
    const g = JSON.parse(flat[i])
    if (g.stamp !== stamp()) continue
    const [seen] = await redis([['GET', 'hg:oauth:seen:' + g.id]])
    out.push({ id: g.id, name: g.name, via: g.via, scopes: g.scopes, at: g.at, seen })
  }
  return out.sort((a, b) => b.at.localeCompare(a.at))
}
export const revoke = (id) => redis([['HDEL', GRANTS, String(id)]])
