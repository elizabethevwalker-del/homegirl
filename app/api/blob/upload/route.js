import { handleUpload } from '@vercel/blob/client'
import { json, sameSite, signedIn } from '../../../../lib/guard'

export const dynamic = 'force-dynamic'

const on = () => !!process.env.BLOB_READ_WRITE_TOKEN
const PATH = /^u\/[a-f0-9]{32}$/

// Is the private file store connected?
export async function GET() {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  return json({ on: on() })
}

// Hands the signed-in device a short-lived pass to upload one file. The file itself goes
// straight to storage, so its size is not limited by this server.
export async function POST(request) {
  if (!(await signedIn())) return json({ error: 'signed_out' }, 401)
  if (!sameSite(request)) return json({ error: 'bad_origin' }, 403)
  if (!on()) return json({ error: 'no_storage' }, 503)
  try {
    const body = await request.json()
    const out = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!PATH.test(pathname)) throw new Error('bad path')
        return {
          allowedContentTypes: ['image/*', 'video/*'],
          maximumSizeInBytes: 210 * 1024 * 1024,
          addRandomSuffix: false,
        }
      },
    })
    return json(out)
  } catch (e) {
    console.error('homegirl upload refused:', String(e?.message || e).slice(0, 200))
    return json({ error: 'upload_refused' }, 400)
  }
}
