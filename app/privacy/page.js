export const metadata = { title: 'Homegirl privacy policy' }

export default function Privacy() {
  return (
    <main className="door">
      <div className="card doc">
        <h1>Privacy policy</h1>
        <p>Homegirl is a private, single-user dashboard. Only its owner can sign in.</p>
        <h2>What Homegirl accesses</h2>
        <p>
          When the owner connects one of her Google accounts, Homegirl can read that account's Gmail messages and Google
          Calendar events, mark messages as read, send replies the owner writes, and add calendar events the owner asks
          for.
        </p>
        <h2>How that data is used</h2>
        <p>
          Google data is used only to show the owner her own mail and calendar inside Homegirl and to carry out the
          actions she takes there. It is not sold, not shared with anyone, not used for advertising, and not used to
          train AI models.
        </p>
        <h2>What is stored</h2>
        <p>
          Homegirl stores an encrypted connection key for each connected Google account so the owner stays connected, and
          the notes and to-dos she saves in the dashboard. Mail and calendar content is fetched when she opens the app and
          is not kept in a separate copy.
        </p>
        <h2>Removing access</h2>
        <p>
          The owner can disconnect any Google account in Homegirl's settings, which deletes its connection key, or remove
          Homegirl at any time from her Google Account under Security, third-party access.
        </p>
        <p>
          Homegirl's use of information received from Google APIs follows the Google API Services User Data Policy,
          including the Limited Use requirements.
        </p>
        <p className="links">
          <a href="/about">About</a> · <a href="/terms">Terms</a>
        </p>
      </div>
    </main>
  )
}
