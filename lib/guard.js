import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { COOKIE, validToken } from './session'

export const json = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

// proxy.js already checks the session. Routes check again so nothing private can be served without it.
export async function signedIn() {
  return validToken((await cookies()).get(COOKIE)?.value)
}

export function sameSite(request) {
  const origin = request.headers.get('origin')
  return !origin || new URL(origin).host === request.headers.get('host')
}

// The address this app is being used at, e.g. https://homegirl-woad.vercel.app
export function originOf(request) {
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host')
  const proto = request.headers.get('x-forwarded-proto') || (process.env.NODE_ENV === 'production' ? 'https' : 'http')
  return proto.split(',')[0] + '://' + host
}
