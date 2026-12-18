import { think } from '../../../lib/ai'
import { configured } from '../../../lib/google'
import { json, signedIn } from '../../../lib/guard'
import { hasStore } from '../../../lib/store'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

// What is switched on, for the status line in Settings. ?brain=1 also asks the model for one
// word, which is the only honest way to know the brain works (costs a tiny fraction of a cent).
export async function GET(request) {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  const out = {
    version: (process.env.VERCEL_GIT_COMMIT_SHA || 'local').slice(0, 7),
    storage: hasStore(),
    google: configured(),
    uploads: !!process.env.BLOB_READ_WRITE_TOKEN,
  }
  if (new URL(request.url).searchParams.get('brain')) {
    try {
      await think(request, { tier: 'quick', messages: [{ role: 'user', content: 'Reply with the single word: ok' }] })
      out.brain = 'on'
    } catch (e) {
      out.brain = e?.code || 'ai_down'
    }
  }
  return json(out)
}
