import { redirect } from 'next/navigation'
import { signedIn } from '../../lib/guard'
import KeyMaker from './maker'

export const dynamic = 'force-dynamic'

export default async function AiKey() {
  if (!(await signedIn())) redirect('/login')
  return (
    <main className="door">
      <div>
        <div className="card">
          <h1>Let your AIs post</h1>
          <KeyMaker />
          <p style={{ marginTop: 14 }}>
            <a href="/">Back to Homegirl</a>
          </p>
        </div>
      </div>
    </main>
  )
}
