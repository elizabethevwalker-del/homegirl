import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { SLOTS, finishConnect, ready } from '../../../../lib/google'
import { originOf, signedIn } from '../../../../lib/guard'

export const dynamic = 'force-dynamic'

// Step 2: Google sends her back here with a one-time code, which is traded for the connection.
export async function GET(request) {
  const origin = originOf(request)
  if (!(await signedIn())) return NextResponse.redirect(origin + '/login')
  const back = (result) => {
    const res = NextResponse.redirect(origin + '/?google=' + result)
    res.cookies.set('hg_gstate', '', { path: '/api/google', maxAge: 0 })
    return res
  }
  const q = new URL(request.url).searchParams
  const state = q.get('state') || ''
  const expected = (await cookies()).get('hg_gstate')?.value || ''
  const slot = state.split('.')[0]
  if (!expected || state !== expected || !SLOTS[slot]) return back('bad_state')
  if (q.get('error')) return back(q.get('error') === 'access_denied' ? 'cancelled' : 'google_down')
  if (!q.get('code') || !ready()) return back('google_down')
  try {
    await finishConnect(origin, slot, q.get('code'))
    return back('connected.' + slot)
  } catch (e) {
    return back(/^[a-z_]+$/.test(e?.code || '') ? e.code : 'google_down')
  }
}
