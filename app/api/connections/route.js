import { NextResponse } from 'next/server'
import { json, originOf, signedIn } from '../../../lib/guard'
import { makeKey, revoke } from '../../../lib/oauth'
import { decide } from '../../../lib/records'
import { hasStore } from '../../../lib/store'

export const dynamic = 'force-dynamic'

// Only her, only from her own Connections page: approve, decline, switch off, or make an access key.
export async function POST(request) {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  if (request.headers.get('origin') !== originOf(request)) return json({ error: 'bad_origin' }, 403)
  if (!hasStore()) return json({ error: 'not_ready' }, 503)
  const f = await request.formData()
  const act = f.get('act')
  if (act === 'approve' || act === 'decline') await decide(f.get('item'), act === 'approve')
  else if (act === 'revoke') await revoke(f.get('id'))
  else if (act === 'key') {
    const name = String(f.get('name') || '').replace(/[^\w .()-]/g, '').slice(0, 40) || 'An assistant'
    const scopes = f.get('write') ? ['homegirl.read', 'homegirl.write'] : ['homegirl.read']
    const key = await makeKey(name, scopes)
    return new Response('Access key for ' + name + ' (shown once, lasts 180 days):\n\n' + key + '\n\nSend it as the header  Authorization: Bearer <key>  to ' + originOf(request) + '/api/v1/overview\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
  }
  return NextResponse.redirect(new URL('/connections', originOf(request)), 303)
}
