// Login session for Homegirl. One owner, one password, one signed cookie.
// Uses Web Crypto only, so the same code runs in proxy.js and in route handlers.

export const COOKIE = 'hg_session'
export const MAX_AGE = 60 * 60 * 24 * 180 // 180 days, so the Home Screen icon opens straight in

const enc = new TextEncoder()
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

export function passwordSet() {
  return typeof process.env.HOMEGIRL_PASSWORD === 'string' && process.env.HOMEGIRL_PASSWORD.length >= 8
}

async function sha256(text) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)))
}

function sameText(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function key() {
  // Changing the password signs every device out, which is what you want.
  const secret = (process.env.SESSION_SECRET || '') + '|homegirl|' + process.env.HOMEGIRL_PASSWORD
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
}

async function sign(payload) {
  return hex(await crypto.subtle.sign('HMAC', await key(), enc.encode(payload)))
}

export async function checkPassword(given) {
  if (!passwordSet() || typeof given !== 'string' || !given || given.length > 512) return false
  // Compare digests so the check takes the same time whatever was typed.
  return sameText(await sha256('hg:' + given), await sha256('hg:' + process.env.HOMEGIRL_PASSWORD))
}

export async function makeToken() {
  const exp = String(Date.now() + MAX_AGE * 1000)
  return exp + '.' + (await sign(exp))
}

export async function validToken(token) {
  if (!passwordSet() || typeof token !== 'string') return false
  const dot = token.indexOf('.')
  if (dot < 1) return false
  const exp = token.slice(0, dot)
  if (!/^\d{13,14}$/.test(exp) || Number(exp) < Date.now()) return false
  return sameText(token.slice(dot + 1), await sign(exp))
}

export const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
  maxAge: MAX_AGE,
}
