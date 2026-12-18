// The mail and calendar actions the dashboard asks for, answered from Google's own APIs
// in the same shape the page got from Claude's connectors.
import { API, GMAIL, GoogleError, account, gfetch } from './google'

const GID = /^[A-Za-z0-9_-]{6,128}$/
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/
const gm = (path) => GMAIL + '/gmail/v1/users/me/' + path
const cal = (path) => API + '/calendar/v3/calendars/primary/' + path

async function pool(items, size, fn) {
  const out = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await fn(items[i])
      }
    }),
  )
  return out
}

/* ---------- reading mail headers ---------- */
function decodeWords(text) {
  return String(text || '').replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=(\s+(?==\?))?/g, (all, charset, kind, data) => {
    try {
      const bytes =
        kind.toLowerCase() === 'b'
          ? Buffer.from(data, 'base64')
          : Buffer.from(data.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))), 'latin1')
      return new TextDecoder(charset).decode(bytes)
    } catch {
      return all
    }
  })
}

// "Ann Lee" <ann@x.com>, bob@y.com  ->  [{ emailAddress, displayName }]
export function parseAddresses(value) {
  const out = []
  let cur = ''
  let quoted = false
  const push = () => {
    const raw = cur.trim()
    cur = ''
    if (!raw) return
    const m = raw.match(/^(.*)<([^<>]+)>\s*$/)
    const emailAddress = (m ? m[2] : raw).trim().toLowerCase()
    if (!EMAIL.test(emailAddress)) return
    const displayName = m ? decodeWords(m[1].trim().replace(/^"(.*)"$/, '$1').replace(/\\(.)/g, '$1')).trim() : ''
    out.push({ emailAddress, displayName: displayName || emailAddress })
  }
  for (const ch of String(value || '')) {
    if (ch === '"') quoted = !quoted
    if (ch === ',' && !quoted) push()
    else cur += ch
  }
  push()
  return out
}

const header = (msg, name) => (msg.payload?.headers || []).find((h) => h.name.toLowerCase() === name)?.value || ''
const viewUrl = (email, threadId) => 'https://mail.google.com/mail/?authuser=' + encodeURIComponent(email) + '#all/' + threadId

function summary(msg, email) {
  const from = parseAddresses(header(msg, 'from'))
  const to = parseAddresses(header(msg, 'to'))
  const cc = parseAddresses(header(msg, 'cc'))
  return {
    id: msg.id,
    threadId: msg.threadId,
    subject: decodeWords(header(msg, 'subject')),
    sender: from[0]?.emailAddress || '',
    toRecipients: to.map((a) => a.emailAddress),
    ccRecipients: cc.map((a) => a.emailAddress),
    addressDisplayNames: [...from, ...to, ...cc],
    snippet: msg.snippet || '',
    date: new Date(Number(msg.internalDate) || Date.parse(header(msg, 'date')) || Date.now()).toISOString(),
    labelIds: msg.labelIds || [],
    viewUrl: viewUrl(email, msg.threadId),
  }
}

/* ---------- reading mail bodies ---------- */
const MAX_BODY = 1_500_000
function bodyOf(part) {
  const data = part.body?.data
  if (!data) return ''
  const type = (part.headers || []).find((h) => h.name.toLowerCase() === 'content-type')?.value || ''
  const charset = (type.match(/charset="?([^";\s]+)/i) || [])[1] || 'utf-8'
  const bytes = Buffer.from(data, 'base64url')
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return bytes.toString('utf8')
  }
}
function walk(part, found) {
  if (!part) return
  if (part.filename) found.attachments.push({ filename: decodeWords(part.filename), mimeType: part.mimeType })
  else if (part.mimeType === 'text/html' && !found.html) found.html = bodyOf(part)
  else if (part.mimeType === 'text/plain' && !found.text) found.text = bodyOf(part)
  for (const p of part.parts || []) walk(p, found)
}
function full(msg, email) {
  const found = { html: '', text: '', attachments: [] }
  walk(msg.payload, found)
  return {
    ...summary(msg, email),
    messageId: header(msg, 'message-id'),
    htmlBody: found.html.length > MAX_BODY ? '' : found.html,
    plaintextBody: found.text.slice(0, MAX_BODY),
    attachments: found.attachments,
  }
}

/* ---------- Gmail ---------- */
const seen = new Map() // thread summaries, kept until the thread changes
const HEADERS = ['Subject', 'From', 'To', 'Cc', 'Date'].map((h) => 'metadataHeaders=' + h).join('&')

async function searchThreads(slot, input) {
  const { email } = await account(slot)
  const q = String(input.query || '').slice(0, 500)
  const max = Math.min(Math.max(Number(input.pageSize) || 20, 1), 50)
  const list = await gfetch(slot, gm('threads?maxResults=' + max + '&q=' + encodeURIComponent(q)))
  const threads = await pool(list.threads || [], 8, async (t) => {
    const key = slot + ':' + t.id + ':' + t.historyId
    let messages = seen.get(key)
    if (!messages) {
      const th = await gfetch(slot, gm('threads/' + t.id + '?format=metadata&' + HEADERS))
      messages = (th.messages || []).map((m) => summary(m, email))
      if (seen.size > 4000) seen.clear()
      seen.set(key, messages)
    }
    return { id: t.id, viewUrl: viewUrl(email, t.id), messages }
  })
  return { threads }
}

async function getThread(slot, input) {
  if (!GID.test(input.threadId || '')) throw new GoogleError('bad_request')
  const { email } = await account(slot)
  const th = await gfetch(slot, gm('threads/' + input.threadId + '?format=full'))
  return { id: th.id, viewUrl: viewUrl(email, th.id), messages: (th.messages || []).map((m) => full(m, email)) }
}

const ALLOWED_LABELS = new Set(['UNREAD', 'STARRED', 'IMPORTANT'])
async function unlabelThread(slot, input) {
  const labels = (input.labelIds || []).filter((l) => ALLOWED_LABELS.has(l))
  if (!GID.test(input.threadId || '') || !labels.length) throw new GoogleError('bad_request')
  await gfetch(slot, gm('threads/' + input.threadId + '/modify'), { method: 'POST', body: JSON.stringify({ removeLabelIds: labels }) })
  seen.clear()
  return { ok: true }
}

const oneLine = (s) => String(s || '').replace(/[\r\n]+/g, ' ').trim()
const word = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + Buffer.from(s, 'utf8').toString('base64') + '?=')
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
const wrap = (b) => b.toString('base64').replace(/(.{76})/g, '$1\r\n')

async function signature(slot, email) {
  try {
    const list = await gfetch(slot, gm('settings/sendAs'))
    const mine = (list.sendAs || []).find((s) => s.sendAsEmail?.toLowerCase() === email) || (list.sendAs || []).find((s) => s.isPrimary)
    return mine?.signature || ''
  } catch {
    return ''
  }
}

// Sends a reply in the same thread. Only ever called when she taps send (twice) in the reply box.
async function reply(slot, input) {
  if (!GID.test(input.messageId || '')) throw new GoogleError('bad_request')
  const text = String(input.body || '').trim()
  const to = (input.to || []).map(oneLine).filter((a) => EMAIL.test(a))
  const cc = (input.cc || []).map(oneLine).filter((a) => EMAIL.test(a))
  if (!text || !to.length || to.length + cc.length > 50 || text.length > 100000) throw new GoogleError('bad_request')
  const { email } = await account(slot)
  const orig = await gfetch(slot, gm('messages/' + input.messageId + '?format=metadata&metadataHeaders=Subject&metadataHeaders=Message-ID&metadataHeaders=References'))
  const subject = oneLine(decodeWords(header(orig, 'subject')))
  const msgId = oneLine(header(orig, 'message-id'))
  const refs = oneLine(header(orig, 'references'))
  const sig = input.includeSignature ? await signature(slot, email) : ''

  const head = [
    'To: ' + to.join(', '),
    ...(cc.length ? ['Cc: ' + cc.join(', ')] : []),
    'Subject: ' + word(/^re:/i.test(subject) ? subject : 'Re: ' + subject),
    ...(msgId ? ['In-Reply-To: ' + msgId, 'References: ' + (refs ? refs + ' ' : '') + msgId] : []),
    'MIME-Version: 1.0',
  ]
  let mime
  if (sig) {
    const plainSig = sig.replace(/<br\s*\/?>|<\/(div|p)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim()
    const boundary = 'hg_' + crypto.randomUUID().replace(/-/g, '')
    mime = [
      ...head,
      'Content-Type: multipart/alternative; boundary="' + boundary + '"',
      '',
      '--' + boundary,
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      wrap(Buffer.from(text + '\n\n' + plainSig, 'utf8')),
      '--' + boundary,
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      wrap(Buffer.from('<div dir="ltr">' + esc(text).replace(/\r?\n/g, '<br>') + '</div><br><div>' + sig + '</div>', 'utf8')),
      '--' + boundary + '--',
      '',
    ]
  } else {
    mime = [...head, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(Buffer.from(text, 'utf8')), '']
  }
  const sent = await gfetch(slot, gm('messages/send'), {
    method: 'POST',
    body: JSON.stringify({ raw: Buffer.from(mime.join('\r\n'), 'utf8').toString('base64url'), threadId: orig.threadId }),
  })
  seen.clear()
  return { id: sent.id, threadId: sent.threadId }
}

/* ---------- Calendar ---------- */
const stamp = (s) => {
  const d = new Date(String(s || ''))
  if (isNaN(d)) throw new GoogleError('bad_request')
  return d.toISOString()
}

async function listEvents(slot, input) {
  const q = new URLSearchParams({
    timeMin: stamp(input.startTime),
    timeMax: stamp(input.endTime),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: String(Math.min(Math.max(Number(input.pageSize) || 50, 1), 250)),
  })
  if (input.fullText) q.set('q', String(input.fullText).slice(0, 200))
  const out = await gfetch(slot, cal('events?' + q))
  return { events: out.items || [] }
}

async function createEvent(slot, input) {
  const summaryText = oneLine(input.summary).slice(0, 300)
  if (!summaryText) throw new GoogleError('bad_request')
  const DAY = /^\d{4}-\d\d-\d\d/
  const tz = /^[A-Za-z_]+\/[A-Za-z_\/+-]+$/.test(input.timeZone || '') ? input.timeZone : undefined
  let start, end
  if (input.allDay) {
    if (!DAY.test(input.startTime || '') || !DAY.test(input.endTime || '')) throw new GoogleError('bad_request')
    start = { date: input.startTime.slice(0, 10) }
    end = { date: input.endTime.slice(0, 10) }
  } else {
    start = { dateTime: stamp(input.startTime), timeZone: tz }
    end = { dateTime: stamp(input.endTime), timeZone: tz }
  }
  const event = {
    summary: summaryText,
    start,
    end,
    location: input.location ? oneLine(input.location).slice(0, 500) : undefined,
    description: input.description ? String(input.description).slice(0, 4000) : undefined,
    ...(input.useDefaultReminders === false ? { reminders: { useDefault: false, overrides: [] } } : {}),
  }
  // No invites go out and no video link is added.
  return gfetch(slot, cal('events?sendUpdates=none'), { method: 'POST', body: JSON.stringify(event) })
}

export const TOOLS = {
  mail: { search_threads: searchThreads, get_thread: getThread, reply, unlabel_thread: unlabelThread },
  cal: { list_events: listEvents, create_event: createEvent },
}
