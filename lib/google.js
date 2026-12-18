// Google sign-in for Homegirl's mail and calendars.
// Each "slot" is one of Elizabeth's Google accounts. The page still calls them by the
// connector names it used inside Claude, so those names are mapped to slots here.
import { hasStore, vaultDel, vaultGet, vaultSet } from './store'

export const SLOTS = {
  work: { label: 'Work', mail: 'Gmail', cal: 'Google Calendar' },
  biz: { label: 'Blacklight', mail: 'Gmail 3cf69e3a', cal: 'Google Calendar d9cc7fad' },
  home: { label: 'Home stuff', mail: 'Gmail a6395b6e', cal: 'Google Calendar 7b843d19' },
  money: { label: 'Money stuff', mail: 'Gmail ebb060fb', cal: 'Google Calendar 4064bbad' },
  jobs: { label: 'Job search', mail: 'Gmail ec9f9e8a', cal: 'Google Calendar 90d56d39' },
}

export function slotFor(srv) {
  for (const [slot, s] of Object.entries(SLOTS)) {
    if (s.mail === srv) return { slot, kind: 'mail' }
    if (s.cal === srv) return { slot, kind: 'cal' }
  }
  return null
}

// Read and send mail (never permanently delete), and read and add calendar events.
export const SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/calendar.events',
]

const dev = process.env.NODE_ENV !== 'production'
// Test hooks only. A deployed app always talks to Google itself.
const AUTH = (dev && process.env.GOOGLE_AUTH_BASE) || 'https://accounts.google.com'
const TOKEN = (dev && process.env.GOOGLE_TOKEN_BASE) || 'https://oauth2.googleapis.com'
export const API = (dev && process.env.GOOGLE_API_BASE) || 'https://www.googleapis.com'
export const GMAIL = (dev && process.env.GOOGLE_API_BASE) || 'https://gmail.googleapis.com'

export const configured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)
export const ready = () => configured() && hasStore()

export class GoogleError extends Error {
  constructor(code, status) {
    super(code)
    this.code = code
    this.status = status || 0
  }
}

/* ---------- keeping the connection keys locked up ---------- */
const enc = new TextEncoder()
const b64 = (buf) => Buffer.from(buf).toString('base64url')
async function vaultKey() {
  const seed = 'hg-google|' + process.env.GOOGLE_CLIENT_SECRET + '|' + (process.env.SESSION_SECRET || '')
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(seed))
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}
async function seal(text) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const out = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await vaultKey(), enc.encode(text))
  return b64(iv) + '.' + b64(out)
}
async function unseal(sealed) {
  const [iv, data] = String(sealed).split('.')
  const out = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: Buffer.from(iv, 'base64url') },
    await vaultKey(),
    Buffer.from(data, 'base64url'),
  )
  return new TextDecoder().decode(out)
}

/* ---------- connect ---------- */
export function authUrl(origin, slot, state) {
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: origin + '/api/google/callback',
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent select_account',
    include_granted_scopes: 'false',
    state,
  })
  return AUTH + '/o/oauth2/v2/auth?' + q
}

async function tokenCall(params) {
  const res = await fetch(TOKEN + '/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      ...params,
    }),
    cache: 'no-store',
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new GoogleError(body.error === 'invalid_grant' ? 'needs_reauth' : 'google_down', res.status)
  return body
}

export async function finishConnect(origin, slot, code) {
  const t = await tokenCall({ code, grant_type: 'authorization_code', redirect_uri: origin + '/api/google/callback' })
  if (!t.refresh_token) throw new GoogleError('no_refresh')
  const granted = String(t.scope || '').split(' ')
  if (!granted.includes(SCOPES[2]) || !granted.includes(SCOPES[3])) throw new GoogleError('missing_scope')
  let email = ''
  try {
    // The token came straight from Google over TLS, so its contents can be read as is.
    email = JSON.parse(Buffer.from(String(t.id_token).split('.')[1], 'base64url').toString('utf8')).email || ''
  } catch {}
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw new GoogleError('no_email')
  email = email.toLowerCase()
  // One Google account can only sit in one slot, or two inboxes would show the same mail.
  const all = await connections()
  for (const [other, c] of Object.entries(all)) if (other !== slot && c.email === email) throw new GoogleError('already_used')
  await vaultSet('google', slot, await seal(JSON.stringify({ email, refresh: t.refresh_token, at: Date.now() })))
  access.delete(slot)
  return email
}

async function records() {
  const raw = await vaultGet('google')
  const out = {}
  for (const slot of Object.keys(SLOTS)) {
    if (!raw[slot]) continue
    try {
      out[slot] = JSON.parse(await unseal(raw[slot]))
    } catch {}
  }
  return out
}

// What the page is allowed to know: which email sits in which slot.
export async function connections() {
  const out = {}
  for (const [slot, r] of Object.entries(await records())) out[slot] = { email: r.email }
  return out
}

export async function disconnect(slot) {
  const r = (await records())[slot]
  if (r) {
    try {
      await fetch(TOKEN + '/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: r.refresh }),
      })
    } catch {}
  }
  await vaultDel('google', slot)
  access.delete(slot)
}

/* ---------- calling Google as one of the accounts ---------- */
const access = new Map() // slot -> { token, until, email }

export async function account(slot) {
  const hit = access.get(slot)
  if (hit && hit.until > Date.now() + 60000) return hit
  const r = (await records())[slot]
  if (!r) throw new GoogleError('server_not_connected')
  const t = await tokenCall({ grant_type: 'refresh_token', refresh_token: r.refresh })
  const fresh = { token: t.access_token, until: Date.now() + (Number(t.expires_in) || 3000) * 1000, email: r.email }
  access.set(slot, fresh)
  return fresh
}

export async function gfetch(slot, url, init = {}) {
  for (let attempt = 0; ; attempt++) {
    const acct = await account(slot)
    const res = await fetch(url, {
      ...init,
      headers: { Authorization: 'Bearer ' + acct.token, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
      cache: 'no-store',
    })
    if (res.status === 401 && attempt === 0) {
      access.delete(slot)
      continue
    }
    if ((res.status === 429 || res.status === 503) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)))
      continue
    }
    if (!res.ok) {
      const why = (await res.text().catch(() => '')).toLowerCase()
      if (res.status === 403 && /ratelimit|quota/.test(why)) {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 700 * (attempt + 1)))
          continue
        }
        throw new GoogleError('google_down', 403)
      }
      throw new GoogleError(res.status === 401 || res.status === 403 ? 'needs_reauth' : res.status === 404 ? 'not_found' : 'google_down', res.status)
    }
    return res.status === 204 ? {} : res.json()
  }
}
