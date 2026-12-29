// PTO Mode, the thinking part: dates, themes, what comes next, and what can wait.
// Nothing in here touches the screen, so it can be tested on its own.
(function (root) {
  const DAY = /^\d{4}-\d\d-\d\d$/
  const pad = (n) => String(n).padStart(2, '0')
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
  const date = (s) => new Date(s + 'T12:00:00')
  const addDays = (s, n) => {
    const d = date(s)
    d.setDate(d.getDate() + n)
    return ymd(d)
  }

  // ---------- the PTO window ----------
  // pto = {from, to, theme, trip}. Both days count: PTO until January 4 includes January 4.
  const valid = (p) => !!p && DAY.test(p.from || '') && DAY.test(p.to || '') && p.from <= p.to && !p.off
  function status(p, now) {
    if (!valid(p)) return 'none'
    const t = ymd(now || new Date())
    return t < p.from ? 'scheduled' : t > p.to ? 'over' : 'on'
  }

  // ---------- themes ----------
  // Add a destination here and it gets its own look. Nothing else needs a new screen.
  const THEMES = {
    vegas: { label: 'Las Vegas', title: 'Las Vegas', match: /vegas/i, zone: 'America/Los_Angeles', art: 'marquee', props: 'dice' },
    vallarta: { label: 'Puerto Vallarta', title: 'Puerto Vallarta', match: /vallarta|cabo|canc[uú]n|tulum|punta mita|sayulita|riviera/i, zone: 'America/Mexico_City', art: 'coast', props: 'shells', skin: 'dream', scene: '/pto/vallarta.webp', tint: '#837ed8' },
    home: { label: 'PTO at home', title: 'Home', match: /(?!)/, zone: '', art: 'home', props: 'pearls' },
  }
  function themeFor(p, trip) {
    if (p && THEMES[p.theme]) return p.theme
    if (!trip) return 'home'
    const name = (trip.name || '') + ' ' + ((trip.trip && trip.trip.name) || '')
    return Object.keys(THEMES).find((k) => THEMES[k].match.test(name)) || 'home'
  }

  // The trip that goes with this PTO: the one she picked, else the first personal trip that touches the dates.
  function tripFor(worlds, p, now) {
    const t = ymd(now || new Date())
    const trips = (worlds || []).filter((w) => w.trip && DAY.test(w.trip.date || ''))
    if (p && p.trip === 'none') return null
    const picked = p && p.trip && trips.find((w) => w.id === p.trip)
    if (picked) return picked
    if (!valid(p)) return null
    const from = p.from > t ? p.from : t
    return (
      trips
        .filter((w) => !w.work && (w.trip.end || w.trip.date) >= from && w.trip.date <= p.to)
        .sort((a, b) => (a.trip.date < b.trip.date ? -1 : 1))[0] || null
    )
  }

  // ---------- calendar ----------
  const FLIGHT = /\bflight\b|\b(WN|UA|AA|DL|B6|AS|F9|NK|AM|Y4|VB)\s?\d{2,4}\b/i
  const AIRPORT = { LAS: 'America/Los_Angeles', LAX: 'America/Los_Angeles', BUR: 'America/Los_Angeles', SFO: 'America/Los_Angeles', HOU: 'America/Chicago', IAH: 'America/Chicago', DAL: 'America/Chicago', AUS: 'America/Chicago', JFK: 'America/New_York', LGA: 'America/New_York', EWR: 'America/New_York', ATL: 'America/New_York', PVR: 'America/Mexico_City', YYZ: 'America/Toronto' }
  const KINDS = [
    ['flight', 'plane', FLIGHT],
    ['spa', 'lotus', /\bspa\b|massage|facial|sauna|photon|hydrotherapy|manicure|pedicure/i],
    ['pilates', 'lotus', /pilates/i],
    ['stretch', 'lotus', /stretch|yoga/i],
    ['dinner', 'fork', /dinner|reservation|brunch|lunch|restaurant|omakase/i],
    ['show', 'star', /concert|show\b|sphere|tickets?|backstreet|tour\b/i],
    ['car', 'car', /uber|lyft|shuttle|transfer|car service|rental car/i],
    ['stay', 'bed', /\bstay\b|hotel|check.?in|check.?out/i],
  ]
  function kindOf(title) {
    const k = KINDS.find((x) => x[2].test(title || ''))
    return k ? { kind: k[0], icon: k[1] } : { kind: 'plan', icon: 'heart' }
  }
  const short = (title, kind) => {
    const fixed = { flight: 'Flight', spa: 'Spa', pilates: 'Pilates', stretch: 'Stretch' }[kind]
    if (fixed) return fixed
    let t = String(title || 'Plans').replace(/^reservation at /i, '').replace(/[:(].*$/, '').trim()
    if (t.length > 18) t = t.slice(0, 19).replace(/\s+\S*$/, '')
    return t || 'Plans'
  }

  // Which clock a time should be read on: the airport for flights, the destination while she is there.
  function zoneFor(e, theme, trip) {
    const title = e.summary || ''
    if (FLIGHT.test(title)) {
      const code = String(e.location || '').match(/\b([A-Z]{3})\b/)
      if (code && AIRPORT[code[1]]) return AIRPORT[code[1]]
    }
    const s = e.start && e.start.dateTime
    const z = THEMES[theme] && THEMES[theme].zone
    if (s && z && trip && trip.trip && !FLIGHT.test(title)) {
      const d = ymd(new Date(s))
      if (d >= addDays(trip.trip.date, -0) && d <= addDays(trip.trip.end || trip.trip.date, 1)) return z
    }
    return (e.start && e.start.timeZone) || undefined
  }
  const inZone = (at, zone) => {
    try {
      const f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      const o = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]))
      return { day: o.year + '-' + o.month + '-' + o.day, hour: +o.hour }
    } catch {
      return { day: ymd(at), hour: at.getHours() }
    }
  }
  const clock = (at, zone) => {
    try {
      return at.toLocaleTimeString('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' })
    } catch {
      return at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    }
  }
  function whenWords(at, zone, now) {
    const t = ymd(now || new Date())
    const z = inZone(at, zone)
    if (z.day === t) return z.hour >= 17 ? 'tonight' : 'today'
    if (z.day === addDays(t, 1)) return 'tomorrow'
    if (z.day < addDays(t, 7)) return date(z.day).toLocaleDateString('en-US', { weekday: 'long' })
    return date(z.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }

  // calendars = [{events, professional}]. Work calendars only give up their flights.
  function plans(calendars, opts) {
    const now = (opts && opts.now) || new Date()
    const seen = new Set()
    const out = []
    for (const c of calendars || []) {
      for (const e of c.events || []) {
        if (e.status === 'cancelled') continue
        const me = (e.attendees || []).find((a) => a.self)
        if (me && me.responseStatus === 'declined') continue
        const title = (e.summary || 'Busy').trim()
        if (c.professional && !FLIGHT.test(title)) continue
        const all = !(e.start && e.start.dateTime)
        const raw = e.start && (e.start.dateTime || e.start.date)
        if (!raw) continue
        const a = new Date(all ? raw + 'T00:00:00' : raw)
        const b = new Date(all ? ((e.end && e.end.date) || raw) + 'T00:00:00' : (e.end && e.end.dateTime) || raw)
        const key = title.toLowerCase() + '|' + +a
        if (seen.has(key)) continue
        seen.add(key)
        const k = kindOf(title)
        const zone = zoneFor(e, opts && opts.theme, opts && opts.trip)
        out.push({ title, a, b, all, ...k, zone, name: short(title, k.kind), location: e.location || '', note: e.description || '', url: e.htmlLink || '' })
      }
    }
    return out.sort((x, y) => x.a - y.a)
  }
  // Trip details, day by day. A saved booking that is already on the calendar is folded into that plan
  // (calendar wins), one that is not gets its own row on its day, and one with no day goes to rest.
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
  const DULL = new Set(['with', 'private', 'session', 'reservation', 'minute', 'flight', 'dinner', 'vegas', 'class', 'from', 'arrive', 'table', 'home'])
  const words = (t) => String(t).toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length > 3 && !DULL.has(x))
  const mins = (t) => {
    const m = /(\d{1,2})(?::(\d\d))?\s*([AP])M/i.exec(String(t))
    return m ? (+m[1] % 12) * 60 + +(m[2] || 0) + (/p/i.test(m[3]) ? 720 : 0) : 1500
  }
  const flightNo = (t) => (/\b([A-Z][A-Z0-9])\s?#?(\d{2,4})\b/.exec(String(t)) || []).slice(1).join('')
  function byDay(list, tiles, a, b) {
    const rows = list.map((e, i) => ({ i, e, day: inZone(e.a, e.zone).day, at: e.all ? -1 : mins(clock(e.a, e.zone)), more: '' }))
    const rest = []
    for (const t of tiles || []) {
      const m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/i.exec(t.v)
      const md = m && '-' + pad(MON.indexOf(m[1].toLowerCase()) + 1) + '-' + pad(+m[2])
      const day = md && [a.slice(0, 4) + md, b.slice(0, 4) + md].find((d) => d >= a && d <= b)
      if (!day) {
        rest.push(t)
        continue
      }
      const stay = /hotel|stay|villa|airbnb|resort/i.test(t.k)
      if (!stay) {
        const no = /flight|outbound|return/i.test(t.k) && flightNo(t.v)
        const mine = words(t.k)
        const hit = rows
          .filter((r) => r.e && !r.used && r.day === day)
          .map((r) => ({ r, n: no ? +(flightNo(r.e.title) === no) : words(r.e.title).filter((x) => mine.includes(x)).length }))
          .sort((x, y) => y.n - x.n)[0]
        if (hit && hit.n) {
          hit.r.used = true
          if (no) hit.r.more = t.v.replace(/^.*?\b\d{1,2},\s*(?=\d{1,2}:)/, '')
          continue
        }
      }
      rows.push({ t, day, at: stay ? 1501 : mins(t.v), more: stay ? t.v : t.v.replace(m[0], '').replace(/^[\s,]+/, '') })
    }
    rows.sort((x, y) => (x.day === y.day ? x.at - y.at : x.day < y.day ? -1 : 1))
    const days = []
    for (const r of rows) {
      if (!days.length || days[days.length - 1].day !== r.day) days.push({ day: r.day, rows: [] })
      days[days.length - 1].rows.push(r)
    }
    return { days, rest }
  }
  const nextTwo = (list, now) => list.filter((e) => !e.all && e.b > (now || new Date())).slice(0, 2)

  // ---------- what can't wait ----------
  const PRO = ['work', 'biz', 'jobs']
  const REASONS = { deadline: 1, approval: 2, emergency: 0, consequence: 3 }

  // A work to-do with a date that lands before she is back counts. Old overdue ones and undated ones do not.
  function dueWhileAway(handle, worlds, p, now) {
    const t = ymd(now || new Date())
    const work = new Set((worlds || []).filter((w) => w.work).map((w) => w.name))
    return (handle || [])
      .filter((h) => !h.done && !h.later && (h.work || work.has(h.world)))
      .filter((h) => {
        const d = String(h.due || '').slice(0, 10)
        return DAY.test(d) && d >= t && d <= p.to
      })
      .sort((a, b) => (a.due < b.due ? -1 : 1))
      .map((h) => {
        const d = String(h.due).slice(0, 10)
        const when = d === t ? 'today' : d === addDays(t, 1) ? 'tomorrow' : date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
        const title = String(h.title || 'A work task').replace(/\u2014/g, ',').replace(/\.$/, '')
        return { id: h.id, task: h.id, reason: 'deadline', line: title + ' is due ' + when + '.' }
      })
  }

  // The model may only pick from the mail it was shown, and only for one of the four real reasons.
  function judged(answer, candidates) {
    const by = new Map(candidates.map((c) => [c.id, c]))
    const out = []
    for (const x of (answer && answer.items) || []) {
      const c = by.get(x && x.id)
      if (!c || !(x.reason in REASONS) || typeof x.line !== 'string' || !x.line.trim()) continue
      let line = x.line.replace(/\u2014/g, ',').replace(/\s+/g, ' ').trim()
      if (line.length > 140) line = line.slice(0, 140).replace(/\s+\S*$/, '') + '...'
      out.push({ id: c.id, srv: c.srv, from: c.from, subject: c.subject, reason: x.reason, line })
      by.delete(c.id)
    }
    return out.sort((a, b) => REASONS[a.reason] - REASONS[b.reason])
  }
  const rank = (list) => list.slice().sort((a, b) => REASONS[a.reason] - REASONS[b.reason])

  const api = { ymd, addDays, date, valid, status, THEMES, themeFor, tripFor, plans, byDay, nextTwo, kindOf, clock, whenWords, inZone, PRO, dueWhileAway, judged, rank, FLIGHT }
  if (typeof module === 'object' && module.exports) module.exports = api
  root.PTOCore = api
})(typeof window !== 'undefined' ? window : globalThis)
