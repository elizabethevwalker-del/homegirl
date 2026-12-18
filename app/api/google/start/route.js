import { NextResponse } from 'next/server'
import { SLOTS, authUrl, configured, ready } from '../../../../lib/google'
import { originOf, signedIn } from '../../../../lib/guard'

export const dynamic = 'force-dynamic'

// Step 1 of connecting a Google account: send her to Google's own sign-in screen.
export async function GET(request) {
  const origin = originOf(request)
  if (!(await signedIn())) return NextResponse.redirect(origin + '/login')
  const slot = new URL(request.url).searchParams.get('slot')
  if (!SLOTS[slot]) return NextResponse.redirect(origin + '/?google=bad_slot')
  if (!ready()) return NextResponse.redirect(origin + '/?google=' + (configured() ? 'no_storage' : 'not_set_up'))

  const nonce = crypto.randomUUID()
  const res = NextResponse.redirect(authUrl(origin, slot, slot + '.' + nonce))
  res.cookies.set('hg_gstate', slot + '.' + nonce, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/google',
    maxAge: 600,
  })
  return res
}
