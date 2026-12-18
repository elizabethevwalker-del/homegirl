import { readFileSync } from 'node:fs'
import path from 'node:path'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { COOKIE, validToken } from '../lib/session'

export const dynamic = 'force-dynamic'

let page = null

// The dashboard itself. It is read from /shell and only sent to a signed-in session.
export async function GET(request) {
  if (!(await validToken((await cookies()).get(COOKIE)?.value))) {
    return NextResponse.redirect(new URL('/login', request.url))
  }
  if (!page || process.env.NODE_ENV !== 'production') {
    page = readFileSync(path.join(process.cwd(), 'shell', 'app.html'), 'utf8')
  }
  return new NextResponse(page, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' },
  })
}
