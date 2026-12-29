// The Studio page: her drama series, what needs her yes, and the weekly numbers.
// Everything it shows comes from two saved records, so no story details live in this code:
//   meta/studio       written by her data file and her AIs (series, episodes, weekly goals, links)
//   meta/studio-calls written here when she taps Approve or sends a change
(function () {
  const H = window.HG
  if (!H) return
  const { S, E, go, put, toast } = H
  const $ = (q) => document.querySelector(q)
  const https = (u) => (/^https:\/\/[^\s"'<>]+$/.test(u || '') ? u : '')
  const card = (h, body, n) => `<div class="card"><header><h2>${h}</h2>${n ? `<span class="n">${n}</span>` : ''}</header><div>${body}</div></div>`
  const local = (s) => {
    const [y, m, d] = String(s).split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  const list = (v) => (Array.isArray(v) ? v : [])
  let writing = '' // the item she is writing a change for
  const drafts = {}

  const data = () => S.meta.studio || null
  const calls = () => (S.meta['studio-calls'] || {}).calls || {}
  // Her answer counts until an AI asks again with a newer version.
  const state = (key, ep, kind) => {
    const c = calls()[key + '-' + kind]
    const asked = ep[kind + 'Asked']
    return c && (!asked || c.at > asked) ? c.v : ep[kind] || 'none'
  }
  const rows = (d) =>
    list(d.series).flatMap((s) =>
      list(s.eps).map((ep) => {
        const key = s.id + '-' + ep.n
        return { s, ep, key, script: state(key, ep, 'script'), video: state(key, ep, 'video') }
      }),
    )
  // One decision at a time: finished cuts first, then the next script in order.
  const asks = (d) => {
    const r = rows(d)
    return [
      ...r.filter((x) => x.video === 'waiting').map((x) => ({ ...x, kind: 'video' })),
      ...r.filter((x) => x.script === 'waiting').map((x) => ({ ...x, kind: 'script' })),
    ]
  }
  const label = (x) =>
    x.ep.live ? ['Out now', 'good']
    : x.video === 'approved' ? ['Done', 'good']
    : x.video === 'waiting' ? ['Cut ready for you', 'hot']
    : x.video === 'changes' ? ['Fixing the cut', 'wait']
    : x.video === 'making' ? ['Filming in Muse', 'wait']
    : x.script === 'approved' ? ['Script approved', 'good']
    : x.script === 'waiting' ? ['Script ready for you', 'hot']
    : x.script === 'changes' ? ['Fixing the script', 'wait']
    : ['Not written yet', 'wait']

  function askBox(a, more) {
    const id = a.key + '-' + a.kind
    const link = https(a.kind === 'video' ? a.ep.watch || a.s.watch : a.ep.doc || a.s.doc)
    const what = a.kind === 'video' ? 'Is this cut good?' : 'Is this script good?'
    return `<p class="s">${E(a.s.name)}</p><h3 class="stq">Episode ${E(a.ep.n)}: ${E(a.ep.title)}</h3>${a.ep.hook ? `<p>${E(a.ep.hook)}</p>` : ''}
      <p class="stw">${what}</p>
      <div class="end" style="justify-content:flex-start;padding-top:8px">${link ? `<a class="ghost" href="${link}" target="_blank" rel="noopener">${a.kind === 'video' ? 'Watch it' : 'Read it'}</a>` : ''}<button class="jelly" data-st-yes="${E(id)}">Approve</button><button class="ghost" data-st-edit="${E(id)}">Change something</button></div>
      ${writing === id ? `<form class="stf" data-st-form="${E(id)}"><label>What should change?<textarea id="st-note" rows="3" placeholder="She wouldn't say it like that">${E(drafts[id] || '')}</textarea></label><div class="end" style="justify-content:flex-start;padding-top:8px"><button class="jelly">Send the note</button></div></form>` : ''}
      ${more ? `<p class="s" style="margin-top:10px">${more} more after this one.</p>` : ''}`
  }

  function week(d) {
    const w = list(d.weeks)
    if (!w.length) return ''
    const now = new Date()
    now.setHours(0, 0, 0, 0)
    const i = w.findLastIndex((x) => local(x.from) <= now)
    const x = w[Math.max(i, 0)]
    const when = local(x.from).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
    const got = x.got || {}
    const goals = [['scripts', 'Scripts approved'], ['eps', 'Episodes finished'], ['live', 'Episodes released'], ['fans', 'New paying fans'], ['money', 'Money in']]
      .filter(([k]) => x[k] || got[k])
      .map(([k, l]) => {
        const has = got[k] != null, g = +x[k] || 0, v = +got[k] || 0, f = (n) => (k === 'money' ? '$' : '') + n.toLocaleString('en-US')
        return `<div class="cat"><div class="t"><span>${l}</span><span>${has ? f(v) : 'Not counted yet'}<span class="s" style="display:inline"> of ${f(g)}</span></span></div><div class="bar"><i style="width:${g ? Math.min(100, Math.round((v / g) * 100)) : has ? 100 : 0}%"></i></div></div>`
      })
      .join('')
    return card(i < 0 ? `Starts ${E(when)}` : `Week ${i + 1}`, `<p><b>${E(x.focus)}</b></p>${x.plan ? `<p class="s">${E(x.plan)}</p>` : ''}${goals || '<p class="s">No numbers to hit this week.</p>'}`)
  }

  function render() {
    const el = $('#v-studio')
    if (!el) return
    const d = data()
    let html
    if (!d) {
      html = `<h2 style="font-size:28px">Studio</h2><div class="card"><header><h2>${S.ready ? 'Nothing here yet' : 'Getting your stuff together...'}</h2></header>${S.ready ? '<p>Load the studio file Claude sent you and your series moves in.</p><div class="end" style="justify-content:flex-start"><button class="jelly" data-hg="import">Load my studio file</button></div>' : ''}</div>`
    } else {
      const a = asks(d), r = rows(d)
      const news = [...S.activity].filter((x) => x.ai && /studio/i.test(x.text || '')).sort((x, y) => new Date(y.at) - new Date(x.at)).slice(0, 3)
      const lead = list(d.series)[0]
      const first = r.filter((x) => x.s === lead)
      const done = first.filter((x) => x.video === 'approved' || x.ep.live).length
      html = `<h2 style="font-size:28px">Studio</h2>
        <div class="hero"><div class="big"><b>${done}/${first.length}</b><span>episodes done</span></div><p>${E(lead?.name || '')}<span>${E(d.next || '')}</span></p></div>
        <div class="grid" style="align-items:start">${card('Needs your yes', a.length ? askBox(a[0], a.length - 1) : '<p class="empty">Nothing waiting on you. It keeps moving.</p>', a.length || '')}${week(d)}</div>
        ${list(d.series).map((s) => card(E(s.name), (s.note ? `<p class="s">${E(s.note)}</p>` : '') + (r.filter((x) => x.s === s).map((x) => {
            const [t, tone] = label(x)
            return `<div class="row"><div><b>${E(x.ep.n)}. ${E(x.ep.title)}</b><span class="s">${E(x.ep.hook || '')}</span></div><span class="tag st-${tone}">${t}</span></div>`
          }).join('') || '<p class="empty">Up next.</p>'))).join('')}
        ${news.length ? card('Latest', news.map((n) => `<div class="row"><span class="dot"></span><div><b style="font-weight:600">${E(n.text)}</b><span class="s">${E(n.who)}</span></div></div>`).join('')) : ''}
        ${list(d.links).some((l) => https(l.url)) ? card('Open', `<div class="end" style="justify-content:flex-start;padding-top:4px;flex-wrap:wrap">${list(d.links).filter((l) => https(l.url)).map((l) => `<a class="ghost" href="${https(l.url)}" target="_blank" rel="noopener">${E(l.name)}</a>`).join('')}</div>`) : ''}`
    }
    if (el._h !== html) {
      el._h = html
      el.innerHTML = html
    }
  }

  function todayCard() {
    const d = data()
    if (!d) return ''
    const a = asks(d)[0]
    return `<div class="card"><header><h2>Studio</h2>${a ? `<span class="n">${asks(d).length}</span>` : ''}<a href="#studio">Open</a></header><div>${a ? `<a class="row stl" href="#studio"><div><b>Episode ${E(a.ep.n)}: ${E(a.ep.title)}</b><span class="s">${a.kind === 'video' ? 'The cut' : 'The script'} needs your yes</span></div></a>` : '<p class="empty">Nothing waiting on you. It keeps moving.</p>'}</div></div>`
  }

  async function answer(id, v, note) {
    const old = calls()
    const next = { ...old, [id]: { v, at: new Date().toISOString(), ...(note ? { note } : {}) } }
    if (!(await put('meta/studio-calls', { calls: next }, 'set'))) return false
    toast(v === 'approved' ? 'Approved.' : 'Note saved. It goes in on the next run.', () => put('meta/studio-calls', { calls: old }, 'set'))
    return true
  }
  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-st-yes],[data-st-edit]')
    if (!b) return
    if (b.dataset.stEdit) {
      writing = writing === b.dataset.stEdit ? '' : b.dataset.stEdit
      go()
      return setTimeout(() => $('#st-note')?.focus(), 80)
    }
    b.disabled = true
    if (await answer(b.dataset.stYes, 'approved')) writing = ''
    b.disabled = false
    go()
  })
  document.addEventListener('input', (ev) => {
    if (ev.target.id === 'st-note') drafts[writing] = ev.target.value
  })
  document.addEventListener('submit', async (ev) => {
    const f = ev.target.closest('[data-st-form]')
    if (!f) return
    ev.preventDefault()
    const id = f.dataset.stForm, note = $('#st-note').value.trim().slice(0, 1500)
    if (!note) return $('#st-note').focus()
    if (await answer(id, 'changes', note)) {
      delete drafts[id]
      writing = ''
      go()
    }
  })
  window.STUDIO = { render, todayCard }
  go()
})()
