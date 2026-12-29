import { createHash, timingSafeEqual } from 'node:crypto'
import { json } from '../../../lib/guard'
import { countToday, hasStore, strikes, vaultGet, writeDoc } from '../../../lib/store'

export const dynamic = 'force-dynamic'

// The door her AIs post through. It can only add a short note to Today: it reads nothing back.
// Send: POST with "Authorization: Bearer <key>" and {"from":"ChatGPT","text":"...","link":"https://..."}
const DAILY = 200
const line = (v, n) => String(v ?? '').replace(/\u2014/g, ', ').replace(/\s+/g, ' ').trim().slice(0, n)
const digest = (v) => createHash('sha256').update(v).digest()

export async function POST(request) {
  if (!hasStore()) return json({ error: 'not_ready' }, 503)
  if ((await strikes('updates')) >= 30) return json({ error: 'locked_for_15_minutes' }, 429)
  const given = /^Bearer\s+(\S{20,200})$/i.exec(request.headers.get('authorization') || '')?.[1] || ''
  const { hash } = await vaultGet('ai')
  if (!hash || !given || !timingSafeEqual(digest(given), Buffer.from(hash, 'hex'))) {
    await strikes('updates', true)
    return json({ error: 'wrong_key' }, 401)
  }
  const raw = await request.text()
  if (raw.length > 4000) return json({ error: 'too_long' }, 413)
  let body
  try {
    body = JSON.parse(raw)
  } catch {
    return json({ error: 'send_json' }, 400)
  }
  const text = line(body?.text, 400)
  if (!text) return json({ error: 'text_required' }, 400)
  if ((await countToday('updates')) > DAILY) return json({ error: 'daily_limit' }, 429)
  const link = line(body?.link, 500)
  const doc = { ai: true, who: line(body?.from, 40) || 'An AI', text, at: new Date().toISOString(), ...(/^https:\/\/\S+$/.test(link) ? { link } : {}) }
  await writeDoc('set', 'activity/ai-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7), doc)
  return json({ ok: true })
}
