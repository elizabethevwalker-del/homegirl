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

async function gather() {
  const live = await connections()
  const slots = Object.keys(SLOTS).filter((s) => live[s])
  const now = new Date()
  const until = new Date(now.getTime() + 200 * 864e5)
  const events = []
  const mails = []
  await Promise.all(
    slots.map(async (slot) => {
      try {
        const out = await TOOLS.cal.list_events(slot, { startTime: now.toISOString(), endTime: until.toISOString(), pageSize: 250 })
        for (const e of out.events || []) {
          if (e.status === 'cancelled') continue
          const allDay = !e.start?.dateTime
          const start = e.start?.dateTime || e.start?.date
          const end = e.end?.dateTime || e.end?.date
          const long = allDay && start && end && new Date(end) - new Date(start) > 864e5
          if (!TRAVEL.test((e.summary || '') + ' ' + (e.location || '')) && !long) continue
          events.push({ calendar: SLOTS[slot].label, title: cut(e.summary, 120), start, end, place: cut(e.location, 80) })
        }
      } catch {}
      try {
        const out = await TOOLS.mail.search_threads(slot, { query: MAILQ, pageSize: 15 })
        for (const t of out.threads || []) {
          const m = (t.messages || []).at(-1)
          if (!m || !TRAVEL.test(m.subject + ' ' + m.snippet)) continue
          mails.push({ slot, id: t.id, inbox: SLOTS[slot].label, from: m.sender, subject: cut(m.subject, 140), date: m.date.slice(0, 10), text: cut(m.snippet, 300) })
        }
      } catch {}
    }),
  )
  // Read the full text of the ones that look like actual confirmations.
  const firm = mails.filter((m) => /confirm|itinerary|e-?ticket|receipt|reservation|booked|your (trip|flight|stay)/i.test(m.subject)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10)
  await Promise.all(
    firm.map(async (m) => {
      try {
        const th = await TOOLS.mail.get_thread(m.slot, { threadId: m.id })
        const last = (th.messages || []).at(-1)
        const body = last?.plaintextBody || String(last?.htmlBody || '').replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')
        if (body) m.text = cut(body, 1800)
      } catch {}
    }),
  )
  return { slots, events: events.slice(0, 90), mails: mails.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40).map(({ slot, id, ...rest }) => rest) }
}

export async function travelCheck(request) {
  const { slots, events, mails } = await gather()
  if (!slots.length) return { ok: false, why: 'no_google' }
  const { data } = await readAll()
  const worlds = data.worlds || {}
  const listed = Object.entries(worlds)
    .filter(([, w]) => w.trip)
    .map(([id, w]) => ({ id, name: w.name, place: w.trip.name, start: w.trip.date, end: w.trip.end || '', note: w.trip.note || '', work: !!w.work, booked: (w.tiles || []).filter((t) => t.t === 'good').map((t) => t.k + ': ' + t.v), open: (w.tiles || []).filter((t) => t.t !== 'good').map((t) => t.k + ': ' + t.v) }))
  const today = ymd(new Date())
  const prompt = `You keep the Travel page of Elizabeth's private dashboard accurate. Today is ${today}. Below are the trips the page lists now, the travel-looking events on her calendars for the next 200 days, and her recent booking emails. Work out what trips she really has coming up and what is booked for each.

Rules:
- A trip needs real evidence: a booking email, or a calendar event that is clearly travel. Never invent a trip, a flight, a time or a hotel.
- Keep every listed trip unless the evidence shows it was cancelled or it has already ended. Use its id.
- "booked" is only for things an email or event confirms. Anything a trip normally needs that has no evidence (flight there, flight home, place to stay) goes in "open".
- If a listed "booked" item has no evidence today, keep it; her earlier notes are trusted. If evidence contradicts a listed item (new time, new hotel, cancelled), use the evidence.
- "work": true for trips for her job (conventions, festivals, premieres, client travel).
- "note": one short line with the single most useful fact, like when she lands or where she stays.
- Trips that are only a day event in her home city, Houston, are not trips.

Listed trips: ${JSON.stringify(listed)}
Calendar: ${JSON.stringify(events)}
Emails: ${JSON.stringify(mails)}

Reply with JSON only: {"trips":[{"id":"listed id, or empty for a new trip","name":"short trip name, max 4 words","place":"city","work":false,"start":"YYYY-MM-DD","end":"YYYY-MM-DD","note":"","booked":[{"k":"Flight out","v":"airline, date, time"}],"open":[{"k":"Hotel","v":"not booked yet"}]}],"cancelled":["ids of listed trips the evidence shows are cancelled"]}. Never use em dashes.`
  const out = await think(request, { tier: 'ask', messages: [{ role: 'user', content: prompt }] })
  const text = (out.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('')
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return { ok: false, why: 'no_answer' }
  let v
  try {
    v = JSON.parse(m[0])
  } catch {
    return { ok: false, why: 'bad_answer' }
  }
  let changed = 0
  const tiles = (t) => [
    ...(Array.isArray(t.booked) ? t.booked : []).slice(0, 8).map((x) => ({ k: cut(x.k, 30), v: cut(x.v, 90), t: 'good' })),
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
  await writeDoc('set', 'meta/travelsync', { at: new Date().toISOString(), trips: (v.trips || []).length, changed, events: events.length, mails: mails.length })
  return { ok: true, changed }
}
