import { NextResponse } from 'next/server'
import { COOKIE, validToken } from './lib/session'

// Everything is private. Only the login screen and what it needs to draw itself are open.
const OPEN = new Set([
  '/login',
  '/about',
  '/privacy',
  '/terms',
  '/api/login',
  '/api/cron/morning', // Vercel's own scheduler calls this; it returns nothing and runs at most once a day
  '/api/cron/hourly', // same, at most once every 10 minutes
  '/api/updates', // her AIs post here; the route checks their key and gives nothing back
  '/mcp', // assistants: needs a token, checked in the route
  '/api/oauth/meta',
  '/api/oauth/register',
  '/api/oauth/token',
  '/oauth/authorize', // sends her to sign in first
  '/connections', // same
  '/.well-known/oauth-protected-resource',
  '/.well-known/oauth-protected-resource/mcp',
  '/.well-known/oauth-authorization-server',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/img/logo.webp',
  '/img/charm.webp',
  '/img/fear1.webp',
])

export async function proxy(request) {
  const { pathname } = request.nextUrl
  if (OPEN.has(pathname) || pathname.startsWith('/icons/') || pathname.startsWith('/api/v1/')) return NextResponse.next()

  if (await validToken(request.cookies.get(COOKIE)?.value)) return NextResponse.next()

  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'signed_out' }, { status: 401 })
  }
  if (pathname !== '/') return new NextResponse(null, { status: 404 })
  return NextResponse.redirect(new URL('/login', request.url))
}

export const config = {
  // Framework build files only hold the login screen's code, nothing personal.
  matcher: ['/((?!_next/static|_next/image).*)'],
}
