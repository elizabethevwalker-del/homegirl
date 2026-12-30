import { NextResponse } from 'next/server'
import { json, originOf, signedIn } from '../../../../lib/guard'
import { SCOPES, getClient, makeCode } from '../../../../lib/oauth'

export const dynamic = 'force-dynamic'

// Her answer on the Allow screen. Requires her session and a request from this site.
export async function POST(request) {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  if (request.headers.get('origin') !== originOf(request)) return json({ error: 'bad_origin' }, 403)
  const f = await request.formData()
  const client = await getClient(f.get('client_id'))
  const redirect = String(f.get('redirect_uri') || '')
  if (!client || !client.redirect_uris.includes(redirect)) return json({ error: 'invalid_request' }, 400)
  const back = new URL(redirect)
  if (f.get('state')) back.searchParams.set('state', String(f.get('state')))
  const scopes = f.getAll('scope').map(String).filter((s) => Object.hasOwn(SCOPES, s))
  const challenge = String(f.get('code_challenge') || '')
  if (f.get('answer') !== 'allow' || !scopes.includes('homegirl.read') || !/^[\w-]{43}$/.test(challenge)) back.searchParams.set('error', 'access_denied')
  else back.searchParams.set('code', await makeCode({ client_id: client.client_id, redirect_uri: redirect, code_challenge: challenge, scopes }))
  return NextResponse.redirect(back, 303)
}
