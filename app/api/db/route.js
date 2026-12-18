import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { COOKIE, validToken } from '../../../lib/session'
import { hasStore, importAll, readAll, writeDoc } from '../../../lib/store'

export const dynamic = 'force-dynamic'

const json = (body, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

// proxy.js already checks the session. This checks again so the data can never be served without it.
async function signedIn() {
  return validToken((await cookies()).get(COOKIE)?.value)
}

export async function GET() {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  if (!hasStore()) return json({ persist: false })
  try {
    const { data, empty } = await readAll()
    return json({ persist: true, empty, data })
  } catch {
    return json({ error: 'store_down' }, 502)
  }
}

export async function POST(request) {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  const origin = request.headers.get('origin')
  if (origin && new URL(origin).host !== request.headers.get('host')) return json({ error: 'bad_origin' }, 403)
  if (!hasStore()) return json({ persist: false })

  let body
  try {
    const text = await request.text()
    if (text.length > 3_000_000) return json({ error: 'too_big' }, 413)
    body = JSON.parse(text)
  } catch {
    return json({ error: 'bad_json' }, 400)
  }

  try {
    if (body.op === 'import') return json({ persist: true, saved: await importAll(body.collections) })
    const ok = await writeDoc(body.op, body.path, body.data)
    return ok ? json({ persist: true, ok: true }) : json({ error: 'bad_request' }, 400)
  } catch {
    return json({ error: 'store_down' }, 502)
  }
}
