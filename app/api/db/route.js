import { json, sameSite, signedIn } from '../../../lib/guard'
import { hasStore, importAll, readAll, version, writeDoc } from '../../../lib/store'

export const dynamic = 'force-dynamic'
const build = (process.env.VERCEL_GIT_COMMIT_SHA || 'local').slice(0, 7)

export async function GET(request) {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  if (!hasStore()) return json({ persist: false })
  try {
    // A device that already has version v only needs to hear "nothing new".
    const have = new URL(request.url).searchParams.get('v')
    if (have !== null) {
      const v = await version()
      if (String(v) === have) return json({ persist: true, same: true, v, build })
    }
    const { data, empty, v } = await readAll()
    return json({ persist: true, empty, data, v, build })
  } catch {
    return json({ error: 'store_down' }, 502)
  }
}

export async function POST(request) {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  if (!sameSite(request)) return json({ error: 'bad_origin' }, 403)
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
    const v = await writeDoc(body.op, body.path, body.data)
    return v === false ? json({ error: 'bad_request' }, 400) : json({ persist: true, ok: true, v })
  } catch {
    return json({ error: 'store_down' }, 502)
  }
}
