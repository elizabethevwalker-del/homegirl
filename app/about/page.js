export const metadata = { title: 'Homegirl' }

export default function About() {
  return (
    <main className="door">
      <div>
        <div className="card doc">
          <img className="charm" src="/img/charm.webp" alt="" />
          <img className="logo" src="/img/logo.webp" alt="Homegirl" />
          <h1>A private dashboard for one person</h1>
          <p>
            Homegirl is a personal dashboard. It shows its owner her own to-dos, mail, calendar and plans in one place. It
            is not a public service and has no sign-up.
          </p>
          <p>
            Homegirl connects to the owner's own Google accounts to show her mail and calendar, to send replies she
            writes, and to add calendar events she asks for.
          </p>
          <p className="links">
            <a href="/login">Sign in</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
          </p>
        </div>
      </div>
    </main>
  )
}
