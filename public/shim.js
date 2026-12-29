/* Homegirl standalone bridge.
   The dashboard page was built to run inside Claude, where it asked Claude for
   a database, file uploads, mail, calendar and more through window.claude.use().
   This file answers those same calls from the app's own server instead, so the
   page itself did not have to change.

   Ready now:  db (saved data, on this device or in Homegirl storage)
               mcp (Gmail and Google Calendar through her own Google sign-in)
               sample (the brain, through Vercel AI Gateway), dictation (talk to type)
               assets (photo and video uploads, in a private Vercel Blob store) */
(() => {
  const COLLECTIONS = ['handle', 'worlds', 'wires', 'crew', 'activity', 'clips', 'orders', 'money', 'meta', 'dumps']
  const ID = /^[\w-]{1,64}$/
  const LOCAL = 'hg-db'
  const plain = (v) => v && typeof v === 'object' && !Array.isArray(v)
  const blank = () => Object.fromEntries(COLLECTIONS.map((c) => [c, {}]))

  const state = { data: blank(), persist: false, loaded: false }
  const listeners = Object.fromEntries(COLLECTIONS.map((c) => [c, new Set()]))
  window.homegirl = state

  /* ---------- local copy ---------- */
  function readLocal() {
    try {
      const d = JSON.parse(localStorage.getItem(LOCAL) || 'null')
      if (!plain(d)) return null
      const out = blank()
      for (const c of COLLECTIONS) if (plain(d[c])) out[c] = d[c]
      return out
    } catch {
      return null
    }
  }
  function saveLocal() {
    try {
      localStorage.setItem(LOCAL, JSON.stringify(state.data))
    } catch {}
  }
  const count = (d) => COLLECTIONS.reduce((n, c) => n + Object.keys(d[c] || {}).length, 0)

  /* ---------- server ---------- */
  async function api(method, body, query) {
    const res = await fetch('/api/db' + (query || ''), {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      credentials: 'same-origin',
    })
    if (res.status === 401) {
      location.replace('/login')
      throw new Error('signed out')
    }
    if (!res.ok) throw new Error('db ' + res.status)
    return res.json()
  }

  function emit(c) {
    const docs = Object.entries(state.data[c] || {}).map(([id, doc]) => ({ id, data: () => ({ ...doc }) }))
    for (const fn of listeners[c]) {
      try {
        fn({ docs })
      } catch (e) {
        console.error(e)
      }
    }
  }
  function adopt(next) {
    for (const c of COLLECTIONS) {
      const a = JSON.stringify(state.data[c] || {})
      const b = JSON.stringify(next[c] || {})
      state.data[c] = next[c] || {}
      if (a !== b || !state.loaded) emit(c)
    }
  }

  let booting = null
  function boot() {
    if (booting) return booting
    booting = (async () => {
      const local = readLocal()
      if (local) adopt(local) // paint right away from the last copy on this device
      let server = null
      try {
        server = await api('GET')
      } catch {}
      if (server && server.persist) {
        state.persist = true
        if (server.empty && local && count(local)) {
          // storage was just connected: move this device's copy up
          try {
            await api('POST', { op: 'import', collections: local })
          } catch {}
          adopt(local)
        } else {
          adopt({ ...blank(), ...server.data })
          saveLocal()
          state.v = server.v
        }
      } else if (!local) {
        adopt(blank())
      }
      state.loaded = true
      for (const c of COLLECTIONS) emit(c)
      setupCard()
    })()
    return booting
  }

  // Every 10 seconds ask the server one small question: anything new since version v?
  // Only when the answer is yes does the full copy come down.
  let asking = false
  async function refresh() {
    if (!state.persist || !state.loaded || document.hidden || writing || asking) return
    asking = true
    try {
      const server = await api('GET', null, state.v === undefined ? '' : '?v=' + state.v)
      // When a newer version of the app is live, load it, unless she is in the middle of typing.
      if (server.build) {
        if (!state.build) state.build = server.build
        else if (state.build !== server.build && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '') && !document.querySelector('dialog[open]')) return location.reload()
      }
      if (server.persist && !server.same && !writing) {
        adopt({ ...blank(), ...server.data })
        saveLocal()
        state.v = server.v
        setupCard()
      }
    } catch {}
    asking = false
  }
  setInterval(refresh, 10000)

  // Every time the page opens or comes back to the front, look at the calendar again for flight changes.
  let flown = 0
  async function checkFlights() {
    if (document.hidden || Date.now() - flown < 20000) return
    flown = Date.now()
    try {
      const res = await fetch('/api/jobs/flights', { method: 'POST', cache: 'no-store', credentials: 'same-origin' })
      if (res.ok) refresh()
    } catch {}
  }
  boot().then(checkFlights)
  document.addEventListener('visibilitychange', checkFlights)
  window.addEventListener('focus', checkFlights)
  window.addEventListener('pageshow', checkFlights)
  document.addEventListener('visibilitychange', () => document.hidden || refresh())
  window.addEventListener('focus', refresh)
  window.addEventListener('pageshow', refresh)

  /* ---------- writes ---------- */
  let writing = 0
  async function write(op, path, body) {
    const [c, id, extra] = String(path).split('/')
    if (extra !== undefined || !COLLECTIONS.includes(c) || !ID.test(id || '')) throw new Error('bad path')
    if (op !== 'delete' && !plain(body)) throw new Error('bad data')
    await boot()
    const before = state.data[c][id]
    const col = { ...state.data[c] }
    if (op === 'delete') delete col[id]
    else col[id] = op === 'update' ? { ...(before || {}), ...body } : { ...body }
    state.data[c] = col
    emit(c)
    saveLocal()
    setupCard()
    if (!state.persist) return
    writing++
    try {
      const out = await api('POST', { op, path, data: op === 'delete' ? undefined : body })
      // if ours was the only change, we are current; otherwise the next check pulls the rest
      if (out && out.v === state.v + 1) state.v = out.v
    } catch (e) {
      // put it back the way it was so the screen never lies about what saved
      const undo = { ...state.data[c] }
      if (before === undefined) delete undo[id]
      else undo[id] = before
      state.data[c] = undo
      emit(c)
      saveLocal()
      throw e
    } finally {
      writing--
    }
  }

  const db = {
    collection: (c) => ({
      onSnapshot(ok, bad) {
        if (!listeners[c]) {
          bad && bad(new Error('unknown collection'))
          return () => {}
        }
        listeners[c].add(ok)
        if (state.loaded) queueMicrotask(() => emit(c))
        else boot().catch((e) => bad && bad(e))
        return () => listeners[c].delete(ok)
      },
    }),
    doc: (path) => ({
      set: (data) => write('set', path, data),
      update: (data) => write('update', path, data),
      delete: () => write('delete', path),
    }),
  }

  /* ---------- Google: mail and calendars ---------- */
  const E = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const google = { status: null, bySrv: {} }
  const repaint = () => window.dispatchEvent(new Event('resize')) // the page redraws itself on resize

  let statusAsk = null
  function loadStatus(force) {
    if (statusAsk && !force) return statusAsk
    statusAsk = fetch('/api/google/status', { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((st) => {
        google.status = st || { configured: false, storage: false, slots: [], down: true }
        google.bySrv = {}
        for (const s of google.status.slots || []) {
          if (!s.email) continue
          google.bySrv[s.mail] = s
          google.bySrv[s.cal] = s
        }
        repaint()
        return google.status
      })
    return statusAsk
  }

  const lines = {} // one request at a time per account, so Google never sees a burst
  const naive = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/
  function call(srv, tool, input) {
    if (!google.bySrv[srv]) return Promise.reject({ code: 'server_not_connected' })
    const body = { ...(input || {}) }
    if (tool === 'list_events' || (tool === 'create_event' && !body.allDay)) {
      // the page speaks in local clock time; Google wants an exact moment
      for (const k of ['startTime', 'endTime']) if (naive.test(body[k] || '')) body[k] = new Date(body[k]).toISOString()
      try {
        body.timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
      } catch {}
    }
    const go = async () => {
      let res
      try {
        res = await fetch('/api/mcp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ srv, tool, input: body }),
          cache: 'no-store',
          credentials: 'same-origin',
        })
      } catch {
        throw { code: 'offline' }
      }
      if (res.status === 401) {
        location.replace('/login')
        throw { code: 'signed_out' }
      }
      const out = await res.json().catch(() => ({}))
      if (!res.ok) throw { code: out.code || 'google_down' }
      return { payload: out.payload }
    }
    const key = google.bySrv[srv].id
    const next = (lines[key] || Promise.resolve()).then(go, go)
    lines[key] = next.catch(() => {})
    return next
  }

  const watchers = []
  function runWatch(w) {
    return call(w.srv, w.tool, w.input).then(
      (result) => w.cb({ type: 'data', result }),
      (e) => w.cb({ type: 'error', code: e && e.code }),
    )
  }
  const mcp = {
    callTool: (srv, tool, input) => call(srv, tool, input),
    watchTool(srv, tool, input, cb, opts) {
      const w = { srv, tool, input, cb }
      watchers.push(w)
      runWatch(w)
      setInterval(() => document.hidden || runWatch(w), Math.max((opts && opts.refetchInterval) || 600000, 60000))
    },
    invalidate(srv) {
      // resolves once every list from that account has been fetched again
      return Promise.all(watchers.filter((w) => w.srv === srv).map((w) => runWatch(w).catch(() => {})))
    },
  }
  document.addEventListener('visibilitychange', () => {
    // coming back to the app after a while: catch up right away
    if (document.hidden) return
    if (Date.now() - (mcp.seen || 0) > 300000) watchers.forEach(runWatch)
    mcp.seen = Date.now()
  })
  mcp.seen = Date.now()

  state.googleHTML = () => {
    const st = google.status
    let body
    if (!st) body = '<p class="s">Checking...</p>'
    else if (st.down) body = '<p class="s">Could not check right now. Close this and try again.</p>'
    else if (!st.configured) body = '<p class="s">Google sign-in needs its two keys added in Vercel first. The steps are in the README.</p>'
    else if (!st.storage) body = '<p class="s">Connect storage to this project in Vercel first (Storage tab, Upstash Redis). That is where the connections are kept.</p>'
    else
      body =
        st.slots
          .map(
            (s) =>
              '<div class="row"><div><b>' + E(s.label) + '</b><span class="s">' + (s.email ? E(s.email) : 'Not connected') + '</span></div>' +
              (s.email
                ? '<button class="ghost sm" data-hg="gdisc" data-slot="' + E(s.id) + '">Disconnect</button>'
                : '<a class="jelly sm" href="/api/google/start?slot=' + E(s.id) + '">Connect</a>') +
              '</div>',
          )
          .join('') +
        '<p class="s" style="margin-top:8px">Each one brings its mail and calendar. Homegirl reads, marks as read, sends only the replies you write, and adds calendar events. It never deletes mail.</p>'
    return '<h2 style="font-size:19px;margin-top:14px">Google accounts</h2>' + body
  }

  async function gdisc(slot) {
    try {
      await fetch('/api/google/disconnect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slot }), credentials: 'same-origin' })
    } catch {}
    location.replace('/')
  }

  // Back from Google's sign-in screen: say how it went, then tidy the address.
  const SAID = {
    cancelled: 'No worries. Nothing was connected.',
    already_used: 'That Google account already sits in another spot. Pick a different account for this one.',
    missing_scope: 'Google needs both boxes checked, mail and calendar. Try again and allow both.',
    no_storage: 'Connect storage in Vercel first, then come back.',
    not_set_up: 'Google sign-in is not set up in Vercel yet.',
  }
  function afterGoogle() {
    const q = new URLSearchParams(location.search).get('google')
    if (!q) return
    history.replaceState(null, '', location.pathname + location.hash)
    loadStatus().then((st) => {
      if (q.startsWith('connected.')) {
        const s = (st.slots || []).find((x) => x.id === q.slice(10))
        const left = (st.slots || []).filter((x) => !x.email).length
        toast((s ? s.label + ' is connected' : 'Connected') + (left ? '. ' + left + ' to go.' : '. That is all five.'))
        if (left) setTimeout(() => document.querySelector('#gear') && document.querySelector('#gear').click(), 900)
      } else toast(SAID[q] || "That didn't go through. Try connecting again.")
    })
  }
  document.addEventListener('DOMContentLoaded', afterGoogle)

  /* ---------- the brain: summaries, to-do checks and questions ---------- */
  const ai = { off: false }
  async function aiCall(payload) {
    if (ai.off) throw { code: 'ai_off' }
    let res
    try {
      res = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), cache: 'no-store', credentials: 'same-origin' })
    } catch {
      throw { code: 'offline' }
    }
    if (res.status === 401) {
      location.replace('/login')
      throw { code: 'signed_out' }
    }
    const out = await res.json().catch(() => ({}))
    if (!res.ok) {
      if (out.code === 'ai_off') {
        ai.off = true // not switched on in Vercel yet: stop asking until the next reload
        repaint()
      }
      throw { code: out.code || 'ai_down' }
    }
    return out
  }
  async function sample(prompt, opts) {
    const tools = (opts && opts.tools) || []
    // a question she typed herself gets the stronger model
    const tier = /\nHer question: /.test(prompt) ? 'ask' : (opts && opts.modelTier) || 'default'
    const defs = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema || t.input_schema }))
    const messages = [{ role: 'user', content: String(prompt) }]
    for (let turn = 0; turn < 8; turn++) {
      const out = await aiCall({ tier, messages, tools: defs })
      const uses = (out.content || []).filter((b) => b.type === 'tool_use')
      if (out.stop_reason !== 'tool_use' || !uses.length) {
        return { text: (out.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('') }
      }
      messages.push({ role: 'assistant', content: out.content })
      const results = await Promise.all(
        uses.map(async (u) => {
          const tool = tools.find((t) => t.name === u.name)
          try {
            if (!tool) throw new Error('Unknown tool')
            const r = await tool.execute(u.input || {})
            return { type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(r ?? null).slice(0, 24000) }
          } catch (e) {
            return { type: 'tool_result', tool_use_id: u.id, content: String((e && e.message) || 'That lookup failed').slice(0, 300), is_error: true }
          }
        }),
      )
      messages.push({ role: 'user', content: results })
    }
    return { text: '' }
  }
  sample.json = async (prompt, opts) => {
    const r = await sample(prompt, opts)
    const m = String(r.text || '').match(/\{[\s\S]*\}/)
    return m ? JSON.parse(m[0]) : null
  }
  // One honest status line in Settings, so "is it on?" never needs guessing.
  const health = { data: null }
  fetch('/api/health?brain=1', { cache: 'no-store', credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((h) => {
      health.data = h
      if (h && h.brain && h.brain !== 'on' && h.brain !== 'rate_limited') ai.off = true
      repaint()
    })
    .catch(() => {})
  state.aiNote = () => {
    const h = health.data
    if (!h) return ''
    const talk = window.SpeechRecognition || window.webkitSpeechRecognition
    const brain = h.brain === 'on' ? 'on' : h.brain === 'rate_limited' ? 'resting until tomorrow' : 'off (' + E(h.brain || 'unknown') + ')'
    return (
      '<p class="s" style="margin-top:8px">Brain: ' + brain +
      ' · Uploads: ' + (h.uploads ? 'on' : 'off') +
      ' · Talk to type: ' + (talk ? 'on' : 'not offered by this browser') +
      ' · Version ' + E(h.version) + '</p>'
    )
  }

  /* ---------- photo and video uploads, kept in her private file store ---------- */
  let uploader = null
  function loadUploader() {
    if (!uploader) {
      uploader = new Promise((ok, bad) => {
        const el = document.createElement('script')
        el.src = '/vendor/blob-upload.js'
        el.onload = () => ok()
        el.onerror = () => { uploader = null; bad({ code: 'offline' }) }
        document.head.append(el)
      })
    }
    return uploader
  }
  const hex32 = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
  const assets = {
    async upload(file, opts) {
      if (file.size > 210 * 1024 * 1024) throw { code: 'too_large' }
      await loadUploader()
      const id = hex32()
      const type = (opts && opts.type) || file.type
      let out
      try {
        out = await window.hgUpload(id, file, type)
      } catch (e) {
        throw { code: /too large|size/i.test(String(e && e.message)) ? 'too_large' : 'upload_failed', message: String((e && e.message) || '') }
      }
      return { id, contentType: (out && out.contentType) || type, sizeBytes: file.size }
    },
    async delete(id) {
      const res = await fetch('/api/blob/file/' + encodeURIComponent(id), { method: 'DELETE', credentials: 'same-origin' })
      if (!res.ok) throw { code: 'delete_failed' }
    },
  }
  const assetsReady = () =>
    fetch('/api/blob/upload', { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : { on: false }))
      .then((s) => (s.on ? assets : null), () => null)

  /* ---------- talk to type, using the browser's own speech recognition ---------- */
  function dictation() {
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Rec) return null
    const on = { final: [], partial: [], state: [] }
    const fire = (k, v) => on[k].forEach((fn) => { try { fn(v) } catch {} })
    let rec = null
    return {
      onFinal: (fn) => on.final.push(fn),
      onPartial: (fn) => on.partial.push(fn),
      onState: (fn) => on.state.push(fn),
      start: () =>
        new Promise((ok, bad) => {
          try {
            rec = new Rec()
            rec.lang = navigator.language || 'en-US'
            rec.interimResults = true
            rec.continuous = true
            let began = false
            rec.onstart = () => { began = true; fire('state', { state: 'listening' }); ok() }
            rec.onresult = (ev) => {
              for (let i = ev.resultIndex; i < ev.results.length; i++) {
                const text = ev.results[i][0].transcript.trim()
                if (!text) continue
                fire(ev.results[i].isFinal ? 'final' : 'partial', { text })
              }
            }
            rec.onerror = (ev) => { if (!began) bad({ code: /not-allowed|service-not-allowed/.test(ev.error) ? 'not_granted' : ev.error }) }
            rec.onend = () => { rec = null; fire('state', { state: 'idle' }) }
            rec.start()
          } catch (e) {
            bad({ code: 'unavailable' })
          }
        }),
      stop: () => { try { rec && rec.stop() } catch {} return Promise.resolve() },
    }
  }

  window.claude = {
    use(name) {
      if (name === 'db') return boot().then(() => db, () => db)
      // mail and calendar switch on once at least one Google account is connected
      if (name === 'mcp') return loadStatus().then(() => (Object.keys(google.bySrv).length ? mcp : null))
      if (name === 'sample') return Promise.resolve(sample)
      if (name === 'dictation') return Promise.resolve(dictation())
      if (name === 'assets') return assetsReady()
      return Promise.resolve(null) // the Mac menu bar extras only exist inside Claude
    },
  }

  /* ---------- load a data file, save a backup, log out ---------- */
  function toast(text) {
    const b = document.querySelector('#undo')
    if (!b) return
    b.firstElementChild.textContent = text
    b.lastElementChild.hidden = true
    b.hidden = false
    clearTimeout(toast.t)
    toast.t = setTimeout(() => (b.hidden = true), 6000)
  }

  async function importFile(file) {
    let parsed
    try {
      parsed = JSON.parse(await file.text())
    } catch {
      return toast("I couldn't read that file. It should be the homegirl-data file.")
    }
    const src = plain(parsed && parsed.collections) ? parsed.collections : parsed
    const clean = {}
    let n = 0
    for (const c of COLLECTIONS) {
      if (!plain(src && src[c])) continue
      clean[c] = {}
      for (const [id, doc] of Object.entries(src[c])) {
        if (ID.test(id) && plain(doc)) {
          clean[c][id] = doc
          n++
        }
      }
    }
    if (!n) return toast("That file didn't have any Homegirl data in it.")
    await boot()
    // A catch-up file (merge: true) adds to what is here instead of replacing it.
    const merge = parsed && parsed.merge === true
    const deep = (a, b) => {
      if (!plain(a) || !plain(b)) return b
      const out = { ...a }
      for (const k of Object.keys(b)) out[k] = deep(a[k], b[k])
      return out
    }
    if (merge && state.persist) await refresh()
    const final = {}
    for (const c of Object.keys(clean)) {
      final[c] = {}
      for (const [id, doc] of Object.entries(clean[c])) final[c][id] = merge ? deep(state.data[c][id], doc) : doc
    }
    if (state.persist) {
      try {
        await api('POST', { op: 'import', collections: final })
      } catch {
        return toast("That didn't save. Try once more.")
      }
    }
    const next = blank()
    for (const c of COLLECTIONS) next[c] = { ...state.data[c], ...(final[c] || {}) }
    adopt(next)
    saveLocal()
    setupCard()
    if (merge) return toast('Caught up. ' + n + ' things brought over.')
    toast('Loaded ' + n + ' things. You are all moved in.')
  }

  function pickFile() {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'application/json,.json'
    input.onchange = () => input.files[0] && importFile(input.files[0])
    input.click()
  }

  function backup() {
    const blob = new Blob([JSON.stringify({ app: 'homegirl', v: 1, savedAt: new Date().toISOString(), collections: state.data }, null, 1)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'homegirl-data-' + new Date().toISOString().slice(0, 10) + '.json'
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }

  async function logout() {
    try {
      await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' })
    } catch {}
    // when storage holds the real copy, don't leave one behind on this device
    if (state.persist) {
      try {
        localStorage.removeItem(LOCAL)
      } catch {}
    }
    location.replace('/login')
  }

  document.addEventListener('click', (ev) => {
    const t = ev.target.closest && ev.target.closest('[data-hg]')
    if (!t) return
    const what = t.dataset.hg
    if (what === 'import') pickFile()
    else if (what === 'backup') backup()
    else if (what === 'logout') logout()
    else if (what === 'gdisc') gdisc(t.dataset.slot)
    else if (what === 'travel') travelNow(true)
  })

  /* ---------- travel: check the page against her real bookings ---------- */
  async function travelNow(asked) {
    if (state.travelBusy) return
    state.travelBusy = true
    repaint()
    let code = ''
    try {
      const res = await fetch('/api/jobs/travel', { method: 'POST', credentials: 'same-origin' })
      if (!res.ok) code = ((await res.json().catch(() => ({}))).code) || 'failed'
    } catch {
      code = 'offline'
    }
    state.travelBusy = false
    await refresh()
    repaint()
    if (!asked) return
    toast(!code ? 'Travel is checked and up to date.' : code === 'just_ran' ? 'I checked a few minutes ago. Give it a bit.' : code === 'not_ready' ? 'Connect storage and Google first.' : "I couldn't finish the travel check. Try again in a minute.")
  }
  // If the morning check has not run in the last 20 hours, run it when she opens the app.
  setTimeout(() => {
    const at = state.data.meta && state.data.meta.travelsync && state.data.meta.travelsync.at
    if (state.persist && Object.keys(google.bySrv).length && (!at || Date.now() - new Date(at) > 20 * 36e5)) travelNow(false)
  }, 15000)

  /* A brand new install has nothing in it yet. Say so, with the one button that fixes it. */
  function setupCard() {
    const main = document.querySelector('main')
    if (!main || !state.loaded) return
    let card = document.querySelector('#hg-setup')
    if (count(state.data)) {
      if (card) card.remove()
      return
    }
    if (card) return
    card = document.createElement('div')
    card.id = 'hg-setup'
    card.className = 'card'
    card.style.marginBottom = '13px'
    card.innerHTML =
      '<header><h2>Welcome home</h2></header><p>This is a fresh Homegirl. Load the homegirl-data file from Claude and everything moves in: to-dos, worlds, orders, money and the rest.</p><div class="end" style="justify-content:flex-start"><button class="jelly" data-hg="import">Load my data file</button></div>'
    const first = main.querySelector('section.view')
    main.insertBefore(card, first)
  }
  document.addEventListener('DOMContentLoaded', () => boot())
})()
