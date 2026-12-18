import { del, get } from '@vercel/blob'
import { NextResponse } from 'next/server'
import { json, sameSite, signedIn } from '../../../../../lib/guard'

export const dynamic = 'force-dynamic'

const ID = /^[a-f0-9]{32}$/

// Serves one of her private photos or videos, only to her signed-in session.
// Passes the Range header through so videos can play and scrub on an iPhone.
export async function GET(request, { params }) {
  if (!(await signedIn())) return new NextResponse(null, { status: 404 })
  const { id } = await params
  if (!ID.test(id) || !process.env.BLOB_READ_WRITE_TOKEN) return new NextResponse(null, { status: 404 })
  const range = request.headers.get('range')
  let file
  try {
    file = await get('u/' + id, { access: 'private', ...(range ? { headers: { Range: range } } : {}) })
  } catch {
    return new NextResponse(null, { status: 502 })
  }
  if (!file || !file.stream) return new NextResponse(null, { status: 404 })
  const from = file.headers
  const headers = new Headers({
    'Content-Type': from.get('content-type') || 'application/octet-stream',
    'Cache-Control': 'private, max-age=86400',
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
  })
  for (const h of ['content-length', 'content-range', 'etag', 'last-modified']) {
    if (from.get(h)) headers.set(h, from.get(h))
  }
  return new NextResponse(file.stream, { status: from.get('content-range') ? 206 : 200, headers })
}

export async function DELETE(request, { params }) {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  if (!sameSite(request)) return json({ error: 'bad_origin' }, 403)
  const { id } = await params
  if (!ID.test(id) || !process.env.BLOB_READ_WRITE_TOKEN) return json({ error: 'bad_request' }, 400)
  try {
    await del('u/' + id)
    return json({ ok: true })
  } catch {
    return json({ error: 'store_down' }, 502)
  }
}
