import { readFileSync } from 'node:fs'
import path from 'node:path'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { COOKIE, validToken } from '../lib/session'

export const dynamic = 'force-dynamic'

let page = null

// The dashboard may only talk to this app. Pictures and trackers inside emails never load,
// so opening a message tells its sender nothing.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  // uploads go straight from the device to Vercel's file storage
  "connect-src 'self' https://vercel.com https://*.blob.vercel-storage.com",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ')

// The dashboard itself. It is read from /shell and only sent to a signed-in session.
export async function GET(request) {
  if (!(await validToken((await cookies()).get(COOKIE)?.value))) {
    return NextResponse.redirect(new URL('/login', request.url))
  }
  if (!page || process.env.NODE_ENV !== 'production') {
    page = readFileSync(path.join(process.cwd(), 'shell', 'app.html'), 'utf8')
  }
  return new NextResponse(page, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': CSP },
  })
}
