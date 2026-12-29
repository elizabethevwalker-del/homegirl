import { createHash, randomBytes } from 'node:crypto'
import { json, sameSite, signedIn } from '../../../../lib/guard'
import { hasStore, vaultSet } from '../../../../lib/store'

export const dynamic = 'force-dynamic'

// Makes a new posting key and retires the old one. Only she can ask, and only its fingerprint is kept.
export async function POST(request) {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  if (!sameSite(request)) return json({ error: 'bad_origin' }, 403)
  if (!hasStore()) return json({ error: 'not_ready' }, 503)
  const key = 'hgk_' + randomBytes(24).toString('base64url')
  await vaultSet('ai', 'hash', createHash('sha256').update(key).digest('hex'))
  return json({ key })
}
