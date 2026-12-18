import { NextResponse } from 'next/server'
import { COOKIE, checkPassword, cookieOptions, makeToken, passwordSet } from '../../../lib/session'
import { clearStrikes, strikes } from '../../../lib/store'

export const dynamic = 'force-dynamic'

const MAX_TRIES = 8 // wrong passwords allowed per 15 minutes
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

export async function POST(request) {
  if (!passwordSet()) return NextResponse.json({ error: 'not_set_up' }, { status: 503 })

  // Only accept the form from this site itself.
  const origin = request.headers.get('origin')
  if (origin && new URL(origin).host !== request.headers.get('host')) {
    return NextResponse.json({ error: 'bad_origin' }, { status: 403 })
  }

  const who = (request.headers.get('x-forwarded-for') || 'local').split(',')[0].trim().slice(0, 64)
  if ((await strikes(who, false)) >= MAX_TRIES) {
    return NextResponse.json({ error: 'locked' }, { status: 429 })
  }

  let password = ''
  try {
    password = (await request.json()).password
  } catch {}

  if (!(await checkPassword(password))) {
    await strikes(who, true)
    await wait(700)
    return NextResponse.json({ error: 'wrong' }, { status: 401 })
  }

  await clearStrikes(who)
  const res = NextResponse.json({ ok: true })
  res.cookies.set(COOKIE, await makeToken(), cookieOptions)
  return res
}
