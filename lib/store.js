// Where Homegirl's saved data lives on the server.
// With Upstash Redis connected (Vercel Marketplace) data syncs across devices.
// Without it the server holds nothing and each device keeps its own copy.

export const COLLECTIONS = ['handle', 'worlds', 'wires', 'crew', 'activity', 'clips', 'orders', 'money', 'meta', 'dumps']
const ID = /^[\w-]{1,64}$/

const url = () => (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '')
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || ''

export const hasStore = () => /^https:\/\//.test(url()) && token().length > 0 || (process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)/.test(url()) && token().length > 0)

async function redis(commands) {
  const res = await fetch(url() + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
    cache: 'no-store',
  })
  if (!res.ok) throw new Error('store ' + res.status)
  const out = await res.json()
  for (const r of out) if (r && r.error) throw new Error('store command failed')
  return out.map((r) => r.result)
}

const keyOf = (c) => 'hg:c:' + c

export function validPath(path) {
  if (typeof path !== 'string') return null
  const [c, id, extra] = path.split('/')
  if (extra !== undefined || !COLLECTIONS.includes(c) || !ID.test(id || '')) return null
  return { c, id }
}

const plain = (v) => v && typeof v === 'object' && !Array.isArray(v)

const VER = 'hg:ver'
export async function version() {
  const [v] = await redis([['GET', VER]])
  return Number(v) || 0
}

export async function readAll() {
  const rows = await redis([...COLLECTIONS.map((c) => ['HGETALL', keyOf(c)]), ['GET', VER]])
  const v = Number(rows[COLLECTIONS.length]) || 0
  const data = {}
  let empty = true
  COLLECTIONS.forEach((c, i) => {
    const flat = rows[i] || []
    const docs = {}
    for (let k = 0; k + 1 < flat.length; k += 2) {
      try {
        docs[flat[k]] = JSON.parse(flat[k + 1])
        empty = false
      } catch {}
    }
    data[c] = docs
  })
  return { data, empty, v }
}

export async function writeDoc(op, path, body) {
  const p = validPath(path)
  if (!p) return false
  if (op === 'delete') {
    const [, v] = await redis([['HDEL', keyOf(p.c), p.id], ['INCR', VER]])
    return Number(v)
  }
  if (!plain(body)) return false
  let doc = body
  if (op === 'update') {
    const [cur] = await redis([['HGET', keyOf(p.c), p.id]])
    let old = {}
    try {
      old = cur ? JSON.parse(cur) : {}
    } catch {}
    doc = { ...old, ...body }
  } else if (op !== 'set') return false
  const [, v] = await redis([['HSET', keyOf(p.c), p.id, JSON.stringify(doc)], ['INCR', VER]])
  return Number(v)
}

// Loads a whole backup. Existing documents with the same id are replaced, others are kept.
export async function importAll(collections) {
  if (!plain(collections)) return 0
  const cmds = []
  let n = 0
  for (const c of COLLECTIONS) {
    const docs = collections[c]
    if (!plain(docs)) continue
    const args = []
    for (const [id, doc] of Object.entries(docs)) {
      if (!ID.test(id) || !plain(doc)) continue
      args.push(id, JSON.stringify(doc))
      n++
    }
    if (args.length) cmds.push(['HSET', keyOf(c), ...args])
  }
  if (cmds.length) await redis([...cmds, ['INCR', VER]])
  return n
}

// Small named records (the Google connections live here). Server only, never sent to the page.
export async function vaultGet(name) {
  const [flat] = await redis([['HGETALL', 'hg:vault:' + name]])
  const out = {}
  for (let k = 0; k + 1 < (flat || []).length; k += 2) out[flat[k]] = flat[k + 1]
  return out
}
export async function vaultSet(name, field, value) {
  await redis([['HSET', 'hg:vault:' + name, field, value]])
}
export async function vaultDel(name, field) {
  await redis([['HDEL', 'hg:vault:' + name, field]])
}

// A simple lock: true for the first caller, false for anyone else until it runs out.
export async function takeLock(name, seconds) {
  const [ok] = await redis([['SET', 'hg:lock:' + name, '1', 'NX', 'EX', String(seconds)]])
  return ok === 'OK'
}

export async function dropLock(name) {
  await redis([['DEL', 'hg:lock:' + name]])
}

// How many times the brain has been used today, so a runaway loop cannot run up a bill.
export async function countToday(name) {
  const key = 'hg:' + name + ':' + new Date().toISOString().slice(0, 10)
  const [n] = await redis([['INCR', key], ['EXPIRE', key, 172800]])
  return Number(n) || 0
}

// Counts wrong passwords so guessing gets shut out. Falls back to memory without a store.
const mem = new Map()
export async function strikes(who, add) {
  const k = 'hg:fail:' + who
  if (hasStore()) {
    try {
      if (add) {
        const [n] = await redis([['INCR', k], ['EXPIRE', k, 900]])
        return Number(n) || 0
      }
      const [n] = await redis([['GET', k]])
      return Number(n) || 0
    } catch {}
  }
  const now = Date.now()
  const cur = mem.get(k)
  const live = cur && cur.until > now ? cur : { n: 0, until: now + 900000 }
  if (add) live.n++
  mem.set(k, live)
  if (mem.size > 5000) mem.clear()
  return live.n
}
export async function clearStrikes(who) {
  mem.delete('hg:fail:' + who)
  if (hasStore()) {
    try {
      await redis([['DEL', 'hg:fail:' + who]])
    } catch {}
  }
}
