// The same rules as the MCP server, as a plain REST API.
//   GET  /api/v1/overview | search?q= | history | approvals | {collection}?q= | {collection}/{id}
//   POST /api/v1/orders/upsert | notes | approvals | {collection}
//   PATCH /api/v1/{collection}/{id}
import { json } from '../../../../lib/guard'
import { whoIs } from '../../../../lib/oauth'
import { Refused, addNote, approvals, createRecord, getRecord, history, listRecords, overview, requestApproval, search, updateRecord, upsertOrder } from '../../../../lib/records'
import { countToday, hasStore } from '../../../../lib/store'

export const dynamic = 'force-dynamic'
const STATUS = { invalid: 400, not_allowed: 403, not_found: 404, conflict: 409, busy: 429 }

async function run(request, { params }) {
  if (!hasStore()) return json({ error: 'not_ready' }, 503)
  const who = await whoIs(request)
  if (!who) return json({ error: 'unauthorized' }, 401)
  if ((await countToday('mcp-' + who.id)) > 3000) return json({ error: 'daily_limit' }, 429)
  const [a, b, extra] = (await params).path
  const q = new URL(request.url).searchParams
  try {
    let body = {}
    if (request.method !== 'GET') {
      const raw = await request.text()
      if (raw.length > 100_000) return json({ error: 'too_long' }, 413)
      try {
        body = JSON.parse(raw)
      } catch {
        return json({ error: 'send_json' }, 400)
      }
    }
    if (extra !== undefined) return json({ error: 'not_found' }, 404)
    if (request.method === 'GET') {
      if (a === 'overview' && !b) return json(await overview(who))
      if (a === 'search' && !b) return json({ results: await search(who, q.get('q')) })
      if (a === 'history' && !b) return json(await history(who, { collection: q.get('collection'), id: q.get('id'), limit: q.get('limit') }))
      if (a === 'approvals' && !b) return json({ approvals: await approvals(who) })
      return json(b ? await getRecord(who, { collection: a, id: b }) : await listRecords(who, { collection: a, query: q.get('q'), limit: q.get('limit') }))
    }
    if (request.method === 'POST') {
      if (a === 'orders' && b === 'upsert') return json(await upsertOrder(who, body))
      if (a === 'notes' && !b) return json(await addNote(who, body))
      if (a === 'approvals' && !b) return json(await requestApproval(who, body))
      if (!b) return json(await createRecord(who, { ...body, collection: a }))
    }
    if (request.method === 'PATCH' && b) return json(await updateRecord(who, { ...body, collection: a, id: b }))
    return json({ error: 'not_found' }, 404)
  } catch (e) {
    if (e instanceof Refused) return json({ error: e.code, message: e.message, ...e.extra }, STATUS[e.code] || 400)
    console.error('api v1', e)
    return json({ error: 'server_error' }, 500)
  }
}
export const GET = run
export const POST = run
export const PATCH = run
