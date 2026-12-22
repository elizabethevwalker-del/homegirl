// The morning travel check. Reads her calendars and booking emails, asks the model what trips
// they add up to, and rewrites the Travel page's trips so the app matches her real bookings.
import { think } from './ai'
import { SLOTS, connections } from './google'
import { TOOLS } from './tools'
import { readAll, writeDoc } from './store'

const ymd = (d) => d.toISOString().slice(0, 10)
const cut = (v, n) => String(v ?? '').replace(/\u2014/g, ', ').replace(/\s+/g, ' ').trim().slice(0, n)
const isDay = (v) => /^\d{4}-\d\d-\d\d$/.test(v || '')
const TRAVEL = /flight|itinerary|e-?ticket|boarding|check-?in|hotel|resort|reservation|booking|confirmation|airbnb|vrbo|villa|rental car|trip|airlines?|united|southwest|delta|american air/i
const MAILQ = 'newer_than:60d -category:promotions (flight OR itinerary OR "e-ticket" OR hotel OR reservation OR "booking confirmation" OR "your trip" OR airbnb OR "rental car")'

const HOME = 'America/Chicago'
const dayIn = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: HOME }).format(new Date(iso))
const niceDay = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: HOME, month: 'short', day: 'numeric' }).format(new Date(iso))
const niceTime = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: HOME, hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
const ALIAS = { NYC: 'New York', LA: 'Los Angeles', DC: 'Washington', SF: 'San Francisco' }
const HOUSTON = /houston|\bhou\b|\biah\b/i

// Gmail puts every booked flight on her calendar as "Flight to City (WN 123)". Pairing the flight out of
// Houston with the next one back gives each trip its real dates without asking a model anything.
function flightPairs(events) {
  const flights = events
    .map((e) => ({ e, m: /^Flight to (.+?)\s*\(([A-Z0-9]{2})\s*(\d{1,4})\)/.exec(e.title || '') }))
    .filter((x) => x.m && x.e.start && x.e.start.includes('T'))
    .map(({ e, m }) => ({ to: m[1].trim(), no: m[2] + ' ' + m[3], start: e.start, end: e.end, from: e.place || '', made: e.made || '' }))
    .filter((f, i, all) => all.findIndex((g) => g.no === f.no && g.start === f.start) === i)
    .sort((a, b) => new Date(a.start) - new Date(b.start))
  const pairs = []
  let out = null
  for (const f of flights) {
    if (HOUSTON.test(f.to)) {
      if (out) pairs.push({ place: out.to, start: dayIn(out.start), end: dayIn(f.end || f.start), out, home: f })
      out = null
    } else if (HOUSTON.test(f.from)) {
      // Two flights out in a row to one place means the booking was changed: the one put on the calendar last is the real one.
      if (out && out.to === f.to && new Date(f.start) - new Date(out.start) < 3 * 864e5) out = f.made >= out.made ? f : out
      else {
        if (out) pairs.push({ place: out.to, start: dayIn(out.start), end: '', out, home: null })
        out = f
      }
    }
  }
  if (out) pairs.push({ place: out.to, start: dayIn(out.start), end: '', out, home: null })
  return pairs
}
const outTile = (p) => ({ k: 'Flight out', v: `${p.out.no}, ${niceDay(p.out.start)}, leaves Houston ${niceTime(p.out.start)}`, t: 'good' })
const homeTile = (p) => ({ k: 'Flight home', v: `${p.home.no}, ${niceDay(p.home.end || p.home.start)}, lands Houston ${niceTime(p.home.end || p.home.start)}`, t: 'good' })

const NOISE = ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS']
const FIRM = /confirm|itinerary|e-?ticket|receipt|reservation|booked|booking|your (trip|flight|stay|order|tickets?)|cancel/i

// The words that find one trip's mail: its city plus whatever the page already lists for it.
function tripTerms(t) {
  const strip = (v) => String(v || '').replace(/\b(\d{1,2}(:\d\d)?\s*(am|pm)?|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|to|and|the|both|stays?|linked|call|book|they'?re|checking|not|booked|yet)\b/gi, ' ').replace(/[^\p{L}' ]/gu, ' ').replace(/\s+/g, ' ').trim()
  const out = new Set([strip(t.place)])
  for (const x of [...t.booked, ...t.open]) out.add(strip(x.split(':')[0]))
  for (const w of strip(t.note).split(',')) out.add(w.trim())
  return [...out].filter((w) => w.length > 2).slice(0, 8)
}

// Only what the sender wrote this time, without the older messages quoted under it.
function fresh(body) {
  return String(body || '').split(/\n_{10,}|\nOn .{10,80} wrote:|\nFrom: .*\n(Sent|Date): /)[0].replace(/\(https?:\/\/[^)\s]*\)|https?:\/\/\S+/g, ' ')
}

async function gather(listed) {
  const live = await connections()
  const slots = Object.keys(SLOTS).filter((s) => live[s])
  const now = new Date()
  const until = new Date(now.getTime() + 200 * 864e5)
  const soon = listed.filter((t) => new Date(t.start) - now < 75 * 864e5)
  const inTrip = (iso) => soon.some((t) => iso >= t.start && iso.slice(0, 10) <= (t.end || t.start))
  const events = []
  const found = new Map()
  const add = (slot, threads, forTrip) => {
    for (const t of threads || []) {
      const m = (t.messages || []).at(-1)
      if (!m || (m.labelIds || []).some((l) => NOISE.includes(l))) continue
      if (!forTrip && !TRAVEL.test(m.subject + ' ' + m.snippet)) continue
      const firm = FIRM.test(m.subject + ' ' + m.snippet)
      const person = (m.labelIds || []).includes('CATEGORY_PERSONAL') || (m.labelIds || []).includes('SENT')
      if (forTrip && !firm && !person) continue
      const key = slot + t.id
      if (!found.has(key)) found.set(key, { slot, id: t.id, inbox: SLOTS[slot].label, from: m.sender, subject: cut(m.subject, 140), date: String(m.date).slice(0, 10), text: cut(m.snippet, 300), score: (forTrip ? 2 : 0) + (firm ? 1 : 0) })
    }
  }
  await Promise.all(
    slots.map(async (slot) => {
      try {
        const out = await TOOLS.cal.list_events(slot, { startTime: now.toISOString(), endTime: until.toISOString(), pageSize: 250 })
        for (const e of out.events || []) {
          if (e.status === 'cancelled') continue
          const allDay = !e.start?.dateTime
          const start = e.start?.dateTime || e.start?.date
          const end = e.end?.dateTime || e.end?.date
          if (!start) continue
          const long = allDay && end && new Date(end) - new Date(start) > 864e5
          const travel = TRAVEL.test((e.summary || '') + ' ' + (e.location || ''))
          // During a trip, everything personal on the calendar is part of it; meetings with guests are not.
          const during = inTrip(start) && !(e.attendees || []).some((a) => !a.self)
          if (!travel && !long && !during) continue
          events.push({ calendar: SLOTS[slot].label, title: cut(e.summary, 120), start, end, zone: e.start?.timeZone || '', place: cut(e.location, 80), made: String(e.created || '').slice(0, 19) })
        }
      } catch {}
    }),
  )
  events.sort((a, b) => (/^Flight to /.test(b.title) ? 1 : 0) - (/^Flight to /.test(a.title) ? 1 : 0) || String(a.start).localeCompare(String(b.start)))
  const pairs = flightPairs(events)
  // A flight pair that no listed trip covers is a trip the page has not heard of yet: look for its mail too.
  const fresh2 = pairs.filter((p) => !listed.some((t) => p.start <= (t.end || t.start) && (p.end || p.start) >= t.start) && new Date(p.start) - now < 75 * 864e5)
  const hunts = [...soon.map((t) => tripTerms(t)), ...fresh2.map((p) => [p.place, ALIAS[p.place]].filter(Boolean))]
  await Promise.all(
    slots.map(async (slot) => {
      try {
        add(slot, (await TOOLS.mail.search_threads(slot, { query: MAILQ, pageSize: 15 })).threads, false)
      } catch {}
      for (const terms of hunts) {
        if (!terms.length) continue
        try {
          add(slot, (await TOOLS.mail.search_threads(slot, { query: 'newer_than:60d -category:promotions {' + terms.map((w) => '"' + w + '"').join(' ') + '}', pageSize: 25 })).threads, true)
        } catch {}
      }
    }),
  )
  // Read the most likely ones in full, newest first, so a change or a reply is never missed.
  const mails = [...found.values()].sort((a, b) => b.score - a.score || b.date.localeCompare(a.date)).slice(0, 45)
  await Promise.all(
    mails.slice(0, 18).map(async (m) => {
      try {
        const th = await TOOLS.mail.get_thread(m.slot, { threadId: m.id })
        const msgs = (th.messages || []).slice(-4)
        const text = msgs
          .map((x) => {
            const body = x.plaintextBody || String(x.htmlBody || '').replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')
            return (msgs.length > 1 ? '[' + String(x.date).slice(0, 10) + ' from ' + x.sender + '] ' : '') + cut(fresh(body), msgs.length > 1 ? 900 : 2200)
          })
          .join(' ')
        if (text.trim()) m.text = text
      } catch {}
    }),
  )
  return { slots, pairs, events: events.slice(0, 110), mails: mails.sort((a, b) => b.date.localeCompare(a.date)).map(({ slot, id, score, ...rest }) => rest) }
}

export async function travelCheck(request) {
  const { data } = await readAll()
  const worlds = data.worlds || {}
  const listed = Object.entries(worlds)
    .filter(([, w]) => w.trip)
    .map(([id, w]) => ({ id, name: w.name, place: w.trip.name, start: w.trip.date, end: w.trip.end || '', note: w.trip.note || '', work: !!w.work, booked: (w.tiles || []).filter((t) => t.t === 'good').map((t) => t.k + ': ' + t.v), open: (w.tiles || []).filter((t) => t.t !== 'good').map((t) => t.k + ': ' + t.v) }))
  const { slots, pairs, events, mails } = await gather(listed)
  if (!slots.length) return { ok: false, why: 'no_google' }
  const tripNames = new Set(listed.map((t) => t.name))
  const todos = Object.entries(data.handle || {})
    .filter(([, h]) => !h.done && (h.travel || tripNames.has(h.world)))
    .map(([id, h]) => ({ id, title: h.title, trip: h.world || '' }))
  const today = new Date(Date.now() - 6 * 36e5).toISOString().slice(0, 10)
  const prompt = `You keep the Travel page of Elizabeth's private dashboard accurate. Today is ${today}. She lives in Houston. Below are the trips the page lists now, her open travel to-dos, the events on her calendars for the next 200 days that look like travel or fall inside a trip, and her recent emails about those trips. Work out what trips she really has coming up and exactly what is booked for each.

Rules:
- Evidence is a booking or confirmation email, a reply from a venue saying something is booked, or a calendar event that is clearly travel. Never invent a trip, a flight, a time or a hotel.
- Newest wins. When an airline, hotel or venue email says a booking was changed or cancelled, use the new details and drop the old ones, even if an older calendar event still shows the old flight. A calendar event made before a change email is the old booking.
- Keep every listed trip unless the evidence shows it was cancelled or it has ended. Use its id. Trip start is the day she leaves home, end is the day she is back.
- "booked" lists every confirmed piece, in the order it happens: each flight (label "Flight out", "Flight home"; value like "WN 2103, Dec 29, 3:40 PM HOU to 4:55 PM LAS, conf 2FAMLJ", always with the day written like Dec 29 and the confirmation code when the email gives one), where she stays (hotel and dates), then each reservation, class, treatment, show or dinner (label is the thing, value is day and time, for example "Dec 30, 5 PM"). Use the local times printed in the email. A calendar time is shown in that calendar's own time zone, so prefer the email.
- A listed "open" item the evidence now confirms moves to "booked" with its real day and time. A listed "booked" item with no evidence today stays as it is; her earlier notes are trusted.
- "open" is only for something she asked for that is not confirmed yet, or a flight or a place to stay that a trip still lacks.
- "note" is one short line with the single most useful fact right now, usually when she leaves or lands.
- Every flight in "Her flights" belongs to a trip in your answer. If no listed trip covers its dates, add a new trip for it.
- A trip is a work trip when her Work inbox or Work calendar has an event, screening or shoot in that city on those dates.
- "work": true for trips for her job (conventions, festivals, premieres, client travel).
- "done" lists the ids of to-dos the evidence shows are finished (for example a "call to book" to-do once that booking is confirmed). Leave out any you are not sure of.
- Day events in Houston are not trips. Newsletters and ads are not evidence.

Listed trips: ${JSON.stringify(listed)}
Open to-dos: ${JSON.stringify(todos)}
Her flights, already worked out from her calendar with changed bookings removed (each one is a real trip; times are Houston time): ${JSON.stringify(pairs.map((p) => ({ to: p.place, leaves: p.start, back: p.end, out: p.out.no, home: p.home ? p.home.no : '' })))}
Calendar: ${JSON.stringify(events)}
Emails: ${JSON.stringify(mails)}

Call save_trips with: {"trips":[{"id":"listed id, or empty for a new trip","name":"short trip name, max 4 words","place":"city","work":false,"start":"YYYY-MM-DD","end":"YYYY-MM-DD","note":"","booked":[{"k":"Flight out","v":"airline and number, day, times"}],"open":[{"k":"Hotel","v":"not booked yet"}]}],"cancelled":["ids of listed trips the evidence shows are cancelled"],"done":["to-do ids"]}. Never use em dashes.`
  // The answer comes back as a filled-in form, so there is nothing to misread and no room to ramble.
  const item = { type: 'object', properties: { k: { type: 'string' }, v: { type: 'string' } }, required: ['k', 'v'] }
  const form = {
    name: 'save_trips',
    description: 'Save the corrected trips for the Travel page.',
    input_schema: {
      type: 'object',
      properties: {
        trips: {
          type: 'array',
          items: {
            type: 'object',
            properties: { id: { type: 'string' }, name: { type: 'string' }, place: { type: 'string' }, work: { type: 'boolean' }, start: { type: 'string' }, end: { type: 'string' }, note: { type: 'string' }, booked: { type: 'array', items: item }, open: { type: 'array', items: item } },
            required: ['id', 'name', 'place', 'work', 'start', 'end', 'note', 'booked', 'open'],
          },
        },
        cancelled: { type: 'array', items: { type: 'string' } },
        done: { type: 'array', items: { type: 'string' } },
      },
      required: ['trips', 'cancelled', 'done'],
    },
  }
  const messages = [{ role: 'user', content: prompt }]
  const read = (o) => {
    const used = (o.content || []).find((b) => b.type === 'tool_use')
    let got = used ? used.input : null
    if (typeof got === 'string') try { got = JSON.parse(got) } catch {}
    if (got && typeof got.trips === 'string') try { got.trips = JSON.parse(got.trips) } catch {}
    if (got && Array.isArray(got.trips)) return got
    if (used) console.error('homegirl travel: form came back as', used.name, typeof used.input, used.input && typeof used.input === 'object' ? Object.entries(used.input).map(([k, x]) => k + ':' + (Array.isArray(x) ? 'list' : typeof x)).join(',') : '')
    const text = (o.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').replace(/<think>[\s\S]*?(<\/think>|$)/g, '')
    try {
      const parsed = JSON.parse((text.match(/\{[\s\S]*\}/) || [''])[0])
      return Array.isArray(parsed.trips) ? parsed : null
    } catch {
      return null
    }
  }
  let out = await think(request, { tier: 'ask', max_tokens: 8000, tools: [form], tool_choice: { type: 'tool', name: 'save_trips' }, thinking: { type: 'disabled' }, messages })
  let v = read(out)
  if (!v) {
    console.error('homegirl travel: first answer unusable. stop:', out.stop_reason, 'blocks:', (out.content || []).map((b) => b.type).join(',') || 'none')
    out = await think(request, { tier: 'quick', max_tokens: 6000, tools: [form], tool_choice: { type: 'tool', name: 'save_trips' }, messages })
    v = read(out)
  }
  if (!v) {
    console.error('homegirl travel: second answer unusable. stop:', out.stop_reason, 'blocks:', (out.content || []).map((b) => b.type).join(',') || 'none')
    return { ok: false, why: 'no_answer' }
  }
  let changed = 0
  const tiles = (t) => [
    ...(Array.isArray(t.booked) ? t.booked : []).slice(0, 14).map((x) => ({ k: cut(x.k, 30), v: cut(x.v, 90), t: 'good' })),
    ...(Array.isArray(t.open) ? t.open : []).slice(0, 6).map((x) => ({ k: cut(x.k, 30), v: cut(x.v, 90), t: 'wait' })),
  ].filter((x) => x.k && x.v)
  for (const t of (v.trips || []).slice(0, 12)) {
    if (!isDay(t.start) || !cut(t.place, 40)) continue
    const end = isDay(t.end) && t.end >= t.start ? t.end : ''
    if ((end || t.start) < today) continue
    const trip = { date: t.start, ...(end ? { end } : {}), name: cut(t.place, 40), note: cut(t.note, 120) }
    const old = t.id && worlds[t.id] && worlds[t.id].trip ? worlds[t.id] : null
    const next = old
      ? { ...old, trip: { ...old.trip, ...trip, note: trip.note || old.trip.note || '' }, tiles: tiles(t) }
      : { name: cut(t.name, 40) || trip.name, work: !!t.work, order: 90, auto: true, trip, tiles: tiles(t) }
    if (old && !end && old.trip.end) next.trip.end = old.trip.end
    const id = old ? t.id : 'trip' + t.start.replace(/-/g, '') + cut(t.place, 12).toLowerCase().replace(/[^a-z0-9]/g, '')
    if (JSON.stringify(worlds[id]) !== JSON.stringify(next)) {
      await writeDoc('set', 'worlds/' + id, next)
      changed++
    }
    worlds[id] = next
  }
  // Whatever the model said, the flights on her calendar are facts: every pair shows up, with the right flight numbers.
  for (const p of pairs) {
    if ((p.end || p.start) < today) continue
    const hit = Object.entries(worlds).find(([, w]) => w.trip && p.start <= (w.trip.end || w.trip.date) && (p.end || p.start) >= w.trip.date)
    const want = [outTile(p), ...(p.home ? [homeTile(p)] : [])]
    if (!hit) {
      const names = [p.place, ALIAS[p.place]].filter(Boolean).map((n) => n.toLowerCase())
      const work = mails.some((m) => m.inbox === SLOTS.work?.label && names.some((n) => (m.subject + ' ' + m.text).toLowerCase().includes(n)))
      const id = 'trip' + p.start.replace(/-/g, '') + p.place.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)
      worlds[id] = { name: p.place, work, order: 90, auto: true, trip: { date: p.start, ...(p.end ? { end: p.end } : {}), name: p.place, note: want[0].v }, tiles: want }
      await writeDoc('set', 'worlds/' + id, worlds[id])
      changed++
      continue
    }
    const [id, w] = hit
    const tl = [...(w.tiles || [])]
    const fix = (tile, no, rx) => {
      const at = tl.findIndex((x) => rx.test(x.k))
      if (at < 0) tl.unshift(tile)
      else if (!String(tl[at].v).replace(/\s|#/g, '').includes(no.replace(/\s/g, ''))) tl[at] = tile
    }
    const HOMEWARD = /flight.*(home|back|houston)|return/i
    if (p.home) fix(homeTile(p), p.home.no, HOMEWARD)
    fix(outTile(p), p.out.no, { test: (k) => /flight|outbound/i.test(k) && !HOMEWARD.test(k) })
    const trip = { ...w.trip, date: p.start < w.trip.date ? p.start : w.trip.date, ...(p.end && p.end > (w.trip.end || '') ? { end: p.end } : {}) }
    const next = { ...w, trip, tiles: tl }
    if (JSON.stringify(next) !== JSON.stringify(w)) {
      worlds[id] = next
      await writeDoc('set', 'worlds/' + id, next)
      changed++
    }
  }
  // Trips Homegirl added itself are cleared once they are over or cancelled. Her own worlds only lose the trip part.
  for (const [id, w] of Object.entries(worlds)) {
    if (!w.trip) continue
    const over = (w.trip.end || w.trip.date) < ymd(new Date(Date.now() - 2 * 864e5))
    const gone = (v.cancelled || []).includes(id)
    if (!over && !gone) continue
    if (w.auto) await writeDoc('delete', 'worlds/' + id)
    else if (gone) {
      const { trip, tiles: _t, ...rest } = w
      await writeDoc('set', 'worlds/' + id, rest)
    } else continue
    changed++
  }
  const open = new Set(todos.map((t) => t.id))
  for (const id of (Array.isArray(v.done) ? v.done : []).slice(0, 10)) {
    if (!open.has(id)) continue
    await writeDoc('update', 'handle/' + id, { done: true, doneAt: new Date().toISOString(), doneBy: 'travel check' })
    changed++
  }
  await writeDoc('set', 'meta/travelsync', { at: new Date().toISOString(), trips: (v.trips || []).length, changed, events: events.length, mails: mails.length })
  return { ok: true, changed, trips: Object.values(worlds).filter((w) => w.trip).length }
}
