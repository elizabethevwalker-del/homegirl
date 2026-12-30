// The records her assistants may read and change, and the rules for changing them.
// Same database as the dashboard: nothing here is a copy.
import { createHash, randomBytes } from 'node:crypto'
import { HISTORY, HISTORY_MAX, changes, readAll, readRaw, record, redis, swapDoc, takeLock, dropLock, writeDoc } from './store'

export class Refused extends Error {
  constructor(code, message, extra) {
    super(message)
    this.code = code
    this.extra = extra
  }
}

/* ---------- what each record may hold ---------- */
const clean = (v) => String(v).replace(/\u2014/g, ', ').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim()
const text = (max) => (v, k) => {
  if (typeof v !== 'string' || !clean(v)) throw new Refused('invalid', k + ' must be non-empty text')
  return clean(v).slice(0, max)
}
const date = (v, k) => {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)?)?$/.test(v) || isNaN(Date.parse(v))) throw new Refused('invalid', k + ' must be a date like 2027-01-02')
  return v
}
const bool = (v, k) => {
  if (typeof v !== 'boolean') throw new Refused('invalid', k + ' must be true or false')
  return v
}
const count = (v, k) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e7) throw new Refused('invalid', k + ' must be a number, 0 or more')
  return v
}
const oneOf = (...list) => (v, k) => {
  if (!list.includes(v)) throw new Refused('invalid', k + ' must be one of: ' + list.join(', '))
  return v
}
const url = (v, k) => {
  if (typeof v !== 'string' || !/^https:\/\/[^\s"'<>]+$/.test(v) || v.length > 1000) throw new Refused('invalid', k + ' must be an https link')
  return v
}
const object = (shape, required = []) => (v, k) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Refused('invalid', k + ' must be an object')
  const out = {}
  for (const [f, val] of Object.entries(v)) {
    if (!Object.hasOwn(shape, f)) throw new Refused('invalid', k + '.' + f + ' is not a field here. Allowed: ' + Object.keys(shape).join(', '))
    out[f] = shape[f](val, k + '.' + f)
  }
  for (const f of required) if (out[f] === undefined) throw new Refused('invalid', k + '.' + f + ' is required')
  return out
}
const list = (item) => (v, k) => {
  if (!Array.isArray(v) || !v.length || v.length > 50) throw new Refused('invalid', k + ' must be a list of 1 to 50')
  return v.map((x, i) => item(x, k + '[' + i + ']'))
}

const same = (a, b) => String(a || '').toLowerCase().replace(/[^a-z0-9]+/g, '') === String(b || '').toLowerCase().replace(/[^a-z0-9]+/g, '')
// Lists only ever grow or update in place, so an assistant cannot wipe one by sending a shorter one.
const mergeBy = (key) => (old, add) => {
  const out = (old || []).map((x) => ({ ...x }))
  for (const a of add) {
    const hit = a[key] && out.find((x) => same(x[key], a[key]))
    if (hit) Object.assign(hit, a)
    else out.push(a)
  }
  return out
}

const pack = object({ item: text(80), qty: count, status: oneOf('ready', 'shipped', 'out', 'delivered'), eta: date, delivered: date, carrier: text(30), num: text(60), url, art: oneOf('book', 'books', 'storage', 'office', 'giftcard', 'clothes', 'game', 'bin', 'ticket', 'movie', 'file') })
const comm = object({ at: date, with: text(80), channel: oneOf('email', 'phone', 'text', 'web', 'in_person', 'other'), direction: oneOf('in', 'out', 'note'), summary: text(600) }, ['with', 'summary'])
const addComms = (old, add) => [...(old || []), ...add.filter((a) => !(old || []).some((o) => o.with === a.with && o.summary === a.summary))].slice(-100)

export const KINDS = {
  orders: {
    about: 'Orders, shipments and gift orders',
    fields: { store: text(40), item: text(120), num: text(60), total: count, placed: date, to: text(30), gift: bool, qty: count, inspection: oneOf('pending', 'passed', 'failed', 'not_needed'), notes: text(1000), comms: list(comm), packs: list(pack) },
    required: ['store', 'item'],
    merge: { comms: addComms },
    title: (d) => [d.store, d.item, d.num].filter(Boolean).join(' · '),
  },
  handle: {
    about: 'To-dos, tasks and deadlines (due is the deadline)',
    fields: { title: text(200), why: text(500), due: date, done: bool, later: bool, world: text(60), work: bool, link: url, notes: text(1000) },
    required: ['title'],
    title: (d) => d.title,
  },
  worlds: {
    about: 'Projects, and trips with their itineraries (trip, tiles, links) and vendor communications (comms)',
    fields: { name: text(60), work: bool, trip: object({ name: text(60), date, end: date }, ['date']), tiles: list(object({ k: text(60), v: text(400) }, ['k', 'v'])), links: list(object({ name: text(80), url }, ['name', 'url'])), comms: list(comm), notes: text(2000) },
    required: ['name'],
    merge: { tiles: mergeBy('k'), links: mergeBy('name'), comms: addComms },
    title: (d) => d.name,
  },
  crew: { about: 'People and collaborators with their status', fields: { name: text(80), lane: text(120), status: text(60) }, required: ['name'], title: (d) => d.name },
  activity: { about: 'The feed of updates', readOnly: true, title: (d) => d.text },
  wires: { about: 'Crossed wires Homegirl has raised', readOnly: true, title: (d) => d.title },
  clips: { about: 'Content clips', readOnly: true, title: (d) => d.title },
  money: { about: 'Money owed and reimbursements (read only)', readOnly: true, scope: 'homegirl.money', title: (d) => d.title || d.name || d.who || 'Money item' },
}

export const visibleKinds = (who) => Object.keys(KINDS).filter((k) => !KINDS[k].scope || who.scopes.includes(KINDS[k].scope))
function kind(who, c) {
  if (!Object.hasOwn(KINDS, c) || !visibleKinds(who).includes(c)) throw new Refused('not_allowed', 'collection must be one of: ' + visibleKinds(who).join(', '))
  return KINDS[c]
}
const need = (who, scope) => {
  if (!who.scopes.includes(scope)) throw new Refused('not_allowed', 'This connection does not have ' + scope + ' access')
}
const ID = /^[\w-]{1,64}$/
const newId = (prefix) => prefix + Date.now().toString(36) + randomBytes(3).toString('hex')
const version = (raw) => createHash('sha256').update(raw).digest('hex').slice(0, 16)

/* ---------- reading ---------- */
export const normNum = (n) => String(n || '').toUpperCase().replace(/^[#\s]+|\s+/g, '')
const baseNum = (n) => normNum(n).replace(/(?<=\d{4,})-\d{1,2}$/, '')
// "KLIM-17969-2" is shipment 2 of KLIM-17969. Two different suffixed numbers are never merged.
const sameOrder = (a, b) => !!a && !!b && (normNum(a) === normNum(b) || baseNum(a) === normNum(b) || normNum(a) === baseNum(b))

export function orderProgress(d) {
  const packs = d.packs || []
  const delivered = packs.filter((p) => p.status === 'delivered').reduce((n, p) => n + (p.qty || 0), 0)
  const all = packs.length > 0 && packs.every((p) => p.status === 'delivered') && (!d.qty || delivered >= d.qty || !delivered)
  const some = packs.some((p) => p.status === 'delivered')
  const top = ['out', 'shipped', 'ready'].find((s) => packs.some((p) => p.status === s))
  return {
    status: all ? 'Delivered' : some ? 'Partially delivered' : { out: 'Out for delivery', shipped: 'On the way', ready: 'Getting ready' }[top] || 'Unknown',
    ...(d.qty ? { ordered: d.qty, delivered: all && !delivered ? d.qty : delivered, remaining: all && !delivered ? 0 : Math.max(d.qty - delivered, 0) } : {}),
  }
}

const shown = (c, id, d, raw) => ({ collection: c, id, version: version(raw ?? JSON.stringify(d)), title: String(KINDS[c].title(d) || id), data: d, ...(c === 'orders' ? { progress: orderProgress(d) } : {}) })

async function all(c) {
  const { data } = await readAll()
  return Object.entries(data[c] || {})
}

export async function listRecords(who, { collection, query, limit = 50 }) {
  need(who, 'homegirl.read')
  kind(who, collection)
  const q = String(query || '').toLowerCase()
  const rows = (await all(collection)).filter(([, d]) => !q || JSON.stringify(d).toLowerCase().includes(q))
  rows.sort((a, b) => String(b[1].at || b[1].placed || b[1].due || '').localeCompare(String(a[1].at || a[1].placed || a[1].due || '')))
  const max = Math.min(Math.max(Number(limit) || 50, 1), 200)
  return { total: rows.length, records: rows.slice(0, max).map(([id, d]) => shown(collection, id, d)) }
}

export async function search(who, query) {
  need(who, 'homegirl.read')
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean)
  const { data } = await readAll()
  const hits = []
  for (const c of visibleKinds(who)) {
    for (const [id, d] of Object.entries(data[c] || {})) {
      const hay = JSON.stringify(d).toLowerCase()
      const score = words.filter((w) => hay.includes(w)).length
      if (score) hits.push({ score, c, id, d })
    }
  }
  hits.sort((a, b) => b.score - a.score)
  return hits.slice(0, 25).map(({ c, id, d }) => ({ id: c + '/' + id, title: String(KINDS[c].title(d) || id) }))
}

export async function getRecord(who, { collection, id }) {
  need(who, 'homegirl.read')
  kind(who, collection)
  const raw = ID.test(id || '') ? await readRaw(collection, id) : null
  if (!raw) throw new Refused('not_found', 'No record ' + collection + '/' + id)
  return shown(collection, id, JSON.parse(raw), raw)
}

export async function history(who, { collection, id, limit = 20 }) {
  need(who, 'homegirl.read')
  const [rows] = await redis([['LRANGE', HISTORY, '0', String(HISTORY_MAX - 1)]])
  const seeMoney = visibleKinds(who).includes('money')
  const want = collection ? collection + '/' + (id || '') : ''
  const out = []
  for (const row of rows || []) {
    const e = JSON.parse(row)
    if (want && !(id ? e.path === want : e.path.startsWith(want))) continue
    const c = e.path.split('/')[0]
    if (c === 'dumps' || (c === 'money' && !seeMoney)) continue // brain dumps stay private
    out.push(e)
    if (out.length >= Math.min(Number(limit) || 20, 100)) break
  }
  return { entries: out }
}

export async function overview(who) {
  need(who, 'homegirl.read')
  const { data } = await readAll()
  const rows = (c) => Object.entries(data[c] || {})
  const today = new Date().toISOString().slice(0, 10)
  const open = rows('handle').filter(([, d]) => !d.done)
  return {
    today,
    collections: Object.fromEntries(visibleKinds(who).map((c) => [c, { about: KINDS[c].about, records: rows(c).length, writable: !KINDS[c].readOnly }])),
    deadlines: open.filter(([, d]) => d.due).sort((a, b) => a[1].due.localeCompare(b[1].due)).slice(0, 15).map(([id, d]) => ({ id, title: d.title, due: d.due, overdue: d.due.slice(0, 10) < today })),
    orders_not_delivered: rows('orders').filter(([, d]) => orderProgress(d).status !== 'Delivered').slice(0, 25).map(([id, d]) => ({ id, store: d.store, item: d.item, num: d.num, ...orderProgress(d), eta: (d.packs || []).filter((p) => p.status !== 'delivered' && p.eta).map((p) => p.eta).sort()[0] })),
    projects_and_trips: rows('worlds').map(([id, d]) => ({ id, name: d.name, ...(d.trip ? { trip: d.trip } : {}) })),
    pending_approvals: (await approvals(who)).filter((a) => a.state === 'pending').length,
  }
}

/* ---------- writing ---------- */
function checked(c, data) {
  const k = KINDS[c]
  if (k.readOnly) throw new Refused('not_allowed', c + ' is read only')
  const out = object(k.fields)(data, c)
  if (!Object.keys(out).length) throw new Refused('invalid', 'Nothing to change')
  return out
}
function sourceOf(source) {
  const s = typeof source === 'string' ? clean(source).slice(0, 300) : ''
  if (!s) throw new Refused('invalid', 'source is required: say where this information came from')
  return s
}

// Is this already on file? Order number or tracking number for orders, name or title for the rest.
export function duplicatesOf(c, data, rows) {
  if (c === 'orders') {
    const n = normNum(data.num)
    const tracks = (data.packs || []).map((p) => normNum(p.num)).filter((t) => t.length > 6)
    let hit = n ? rows.filter(([, d]) => sameOrder(d.num, data.num)) : []
    if (!hit.length && tracks.length) hit = rows.filter(([, d]) => (d.packs || []).some((p) => tracks.includes(normNum(p.num))))
    if (!hit.length && data.store && data.item) hit = rows.filter(([, d]) => (!d.num || !n) && same(d.store, data.store) && same(d.item, data.item))
    return hit
  }
  const key = c === 'handle' ? 'title' : 'name'
  return rows.filter(([, d]) => same(d[key], data[key]) && !(c === 'handle' && d.done))
}

async function locked(name, fn) {
  for (let i = 0; i < 25; i++) {
    if (await takeLock(name, 20)) {
      try {
        return await fn()
      } finally {
        await dropLock(name)
      }
    }
    await new Promise((r) => setTimeout(r, 120))
  }
  throw new Refused('busy', 'Another update is in progress. Try again.')
}

async function save(who, c, id, raw, doc, source, op) {
  if (!(await swapDoc(c, id, raw, doc))) throw new Refused('conflict', 'This record changed while you were updating it. Read it again.')
  const diff = changes(raw ? JSON.parse(raw) : null, doc)
  if (diff) await record({ path: c + '/' + id, op, actor: who.name, source, ...diff })
}

export async function createRecord(who, { collection, data, source, confirm_new }) {
  need(who, 'homegirl.write')
  kind(who, collection)
  const clean_ = checked(collection, data)
  for (const f of KINDS[collection].required) if (clean_[f] === undefined) throw new Refused('invalid', f + ' is required')
  const src = sourceOf(source)
  return locked('create-' + collection, async () => {
    const rows = await all(collection)
    const dupes = duplicatesOf(collection, clean_, rows)
    // An exact order number is never a new order. A look-alike name can be, if the assistant says so.
    const exact = dupes.filter(([, d]) => collection === 'orders' && sameOrder(d.num, clean_.num))
    if (exact.length || (dupes.length && !confirm_new)) {
      return { created: false, duplicate: true, message: 'Already on file. Update the existing record instead.', existing: dupes.map(([id, d]) => shown(collection, id, d)) }
    }
    const id = newId(collection[0])
    await save(who, collection, id, null, { ...clean_, updatedBy: who.name, updatedAt: new Date().toISOString() }, src, 'create')
    return { created: true, record: await getRecord(who, { collection, id }) }
  })
}

export async function updateRecord(who, { collection, id, changes: wanted, source, expected_version }) {
  need(who, 'homegirl.write')
  kind(who, collection)
  const next = checked(collection, wanted)
  const src = sourceOf(source)
  if (next.packs) throw new Refused('invalid', 'Use upsert_order to change shipments')
  const raw = ID.test(id || '') ? await readRaw(collection, id) : null
  if (!raw) throw new Refused('not_found', 'No record ' + collection + '/' + id)
  if (expected_version && expected_version !== version(raw)) throw new Refused('conflict', 'This record changed since you read it. Read it again.', { current: shown(collection, id, JSON.parse(raw), raw) })
  const old = JSON.parse(raw)
  const merged = { ...old }
  for (const [f, v] of Object.entries(next)) merged[f] = KINDS[collection].merge?.[f] ? KINDS[collection].merge[f](old[f], v) : v
  if (collection === 'handle' && next.done === true && !old.done) merged.doneAt = new Date().toISOString()
  if (!changes(old, merged)) return { updated: false, message: 'Already up to date.', record: shown(collection, id, old, raw) }
  merged.updatedBy = who.name
  merged.updatedAt = new Date().toISOString()
  await save(who, collection, id, raw, merged, src, 'update')
  return { updated: true, record: await getRecord(who, { collection, id }) }
}

function mergePacks(old, add, fallbackItem) {
  const out = (old || []).map((p) => ({ ...p }))
  for (const a of add) {
    let hit = a.num && out.find((p) => normNum(p.num) === normNum(a.num))
    // A shipment saved without tracking is claimed by the first tracking number that fits its size.
    if (!hit && a.num) hit = out.find((p) => !p.num && (!a.qty || !p.qty || a.qty === p.qty))
    if (!hit && !a.num && a.qty) hit = out.find((p) => p.qty === a.qty)
    if (hit) Object.assign(hit, a)
    else out.push({ item: fallbackItem, status: 'ready', art: 'storage', ...a })
  }
  return out
}

// Adds or updates one order, matched by its order number. Never makes a second copy.
export async function upsertOrder(who, { order_number, order, source, record_id }) {
  need(who, 'homegirl.write')
  const num = text(60)(order_number, 'order_number')
  const next = checked('orders', { ...(order || {}), num })
  const src = sourceOf(source)
  return locked('create-orders', async () => {
    const rows = await all('orders')
    let hits = duplicatesOf('orders', next, rows)
    if (record_id) hits = rows.filter(([id]) => id === record_id)
    if (record_id && !hits.length) throw new Refused('not_found', 'No order record ' + record_id)
    if (hits.length > 1) return { saved: false, ambiguous: true, message: 'More than one record matches. Call again with record_id.', matches: hits.map(([id, d]) => shown('orders', id, d)) }
    if (!hits.length) {
      for (const f of KINDS.orders.required) if (next[f] === undefined) throw new Refused('invalid', 'New order: ' + f + ' is required')
      const id = newId('o')
      const doc = { ...next, ...(next.packs ? { packs: mergePacks([], next.packs, next.item.slice(0, 80)) } : { packs: [] }), updatedBy: who.name, updatedAt: new Date().toISOString() }
      await save(who, 'orders', id, null, doc, src, 'create')
      return { saved: true, created: true, record: await getRecord(who, { collection: 'orders', id }) }
    }
    const [id] = hits[0]
    const raw = await readRaw('orders', id)
    const old = JSON.parse(raw)
    const merged = { ...old }
    for (const [f, v] of Object.entries(next)) {
      if (f === 'packs') merged.packs = mergePacks(old.packs, v, (next.item || old.item || '').slice(0, 80))
      else if (f === 'comms') merged.comms = addComms(old.comms, v)
      else if (f === 'num' && old.num) continue
      else merged[f] = v
    }
    if (!changes(old, merged)) return { saved: false, created: false, message: 'Already up to date.', record: shown('orders', id, old, raw) }
    merged.updatedBy = who.name
    merged.updatedAt = new Date().toISOString()
    await save(who, 'orders', id, raw, merged, src, 'update')
    return { saved: true, created: false, record: await getRecord(who, { collection: 'orders', id }) }
  })
}

export async function addNote(who, { text: note, link, source }) {
  need(who, 'homegirl.write')
  const doc = { ai: true, who: who.name, text: text(400)(note, 'text'), at: new Date().toISOString(), source: sourceOf(source), ...(link ? { link: url(link, 'link') } : {}) }
  const id = newId('ai-')
  await writeDoc('set', 'activity/' + id, doc)
  return { posted: true, id }
}

/* ---------- things only she can say yes to ---------- */
export const ACTIONS = ['delete', 'cancel', 'purchase', 'payment', 'send_message']
const APPROVALS = 'hg:approvals'

export async function requestApproval(who, { action, summary, collection, id, source }) {
  need(who, 'homegirl.write')
  oneOf(...ACTIONS)(action, 'action')
  const src = sourceOf(source)
  if (action === 'delete' || action === 'cancel') {
    if (kind(who, collection).readOnly || !ID.test(id || '') || !(await readRaw(collection, id))) throw new Refused('invalid', 'delete and cancel need an existing, writable collection and id')
  }
  const open = (await approvals(who, true)).filter((a) => a.state === 'pending')
  const dupe = open.find((a) => a.action === action && a.collection === collection && a.id === id && a.summary === clean(summary || ''))
  if (dupe) return { requested: false, approval: dupe, message: 'Already waiting for her.' }
  if (open.length >= 50) throw new Refused('busy', 'Too many requests are already waiting.')
  const req = { ref: newId('ap'), action, summary: text(600)(summary, 'summary'), ...(collection && id ? { collection, id } : {}), by: who.name, source: src, at: new Date().toISOString(), state: 'pending' }
  await redis([['HSET', APPROVALS, req.ref, JSON.stringify(req)]])
  await writeDoc('set', 'activity/' + req.ref, { ai: true, who: who.name, text: 'Needs your OK: ' + req.summary.slice(0, 300), at: req.at })
  return { requested: true, approval: req, message: 'Nothing has happened. Elizabeth decides in Homegirl under Connections.' }
}

export async function approvals(who, everything) {
  if (who) need(who, 'homegirl.read')
  const [flat] = await redis([['HGETALL', APPROVALS]])
  const out = []
  for (let i = 1; i < (flat || []).length; i += 2) out.push(JSON.parse(flat[i]))
  out.sort((a, b) => b.at.localeCompare(a.at))
  return everything ? out : out.slice(0, 30)
}

// Only ever called from her signed-in Connections page.
export async function decide(ref, yes) {
  return locked('decide', async () => {
    const [cur] = await redis([['HGET', APPROVALS, String(ref)]])
    if (!cur) return null
    const req = JSON.parse(cur)
    if (req.state !== 'pending') return req
    req.state = yes ? 'approved' : 'declined'
    req.decidedAt = new Date().toISOString()
    const by = { actor: 'Elizabeth', source: 'Approved ' + req.by + "'s request: " + req.summary }
    if (yes && req.action === 'delete') {
      await writeDoc('delete', req.collection + '/' + req.id, undefined, by)
      req.done = 'Deleted. The old copy is kept in history.'
    } else if (yes && req.action === 'cancel') {
      await writeDoc('update', req.collection + '/' + req.id, { cancelled: req.decidedAt }, by)
      req.done = 'Marked cancelled in Homegirl. Nothing was sent to any vendor.'
    } else if (yes) req.done = 'Your OK is recorded. Homegirl did not send or pay anything.'
    await redis([['HSET', APPROVALS, req.ref, JSON.stringify(req)]])
    return req
  })
}
