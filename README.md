# Homegirl

Elizabeth's private dashboard as its own web app. Runs on Vercel, opens from a Home Screen icon, and only opens for her.

## Deploy on Vercel

1. In Vercel choose Add New, Project, and import `elizabethevwalker-del/homegirl`. Leave every build setting as is (it is a Next.js app).
2. Before the first deploy, open Environment Variables and add `HOMEGIRL_PASSWORD` with a long passphrase only you know (8 characters minimum, longer is better).
3. Deploy. Open the address Vercel gives you, type the password, and you are in.
4. On your iPhone open that address in Safari, tap Share, then Add to Home Screen. The pink heart icon opens straight into the dashboard. You stay signed in for 180 days per device.
5. In Homegirl tap the gear, then Load my data file, and pick the `homegirl-data.json` file. That brings over your to-dos, worlds, orders, money and the rest.

Changing `HOMEGIRL_PASSWORD` in Vercel (and redeploying) signs every device out.

## What works today

- Every page from the original: Today, Mail, Money, Travel, Orders, Studio, Content, Calm, What's tea, brain dump, settings.
- The same look, day and night skins included.
- Login. Nothing on the site loads without it except the login screen itself.
- Saved data. Without storage connected, data is kept on the device you use. With storage connected, every device shows the same thing.
- Mail and calendar from your five Google accounts, once Google sign-in is set up (next section): read, open, mark as read, reply from the reply box, and add calendar events.

## Turn on Google mail and calendar

One time setup, about 15 minutes. Do it on a laptop.

1. Storage. In Vercel open the Homegirl project, Storage tab, create an Upstash Redis database and connect it to the project. This is where the Google connections are kept (locked with a key only the app has).
2. Google Cloud. At console.cloud.google.com create a project named Homegirl.
3. In APIs and Services, Library, enable **Gmail API** and **Google Calendar API**.
4. In Google Auth Platform, fill in Branding (app name Homegirl, a contact address), then under Audience choose **External** and press **Publish app** so it is In production. If it stays in Testing, Google ends every connection after 7 days.
5. Under Clients, create an OAuth entry of type **Web application**. Add this Authorized redirect URI exactly:
   `https://homegirl-woad.vercel.app/api/google/callback`
6. Google shows two values for that entry, an ID and a secret. Add them in Vercel under Settings, Environment Variables, using the two Google names listed in `.env.example`. Redeploy.
7. In Homegirl tap the gear. Under Google accounts tap Connect next to each of the five and pick the matching Google account. Google shows a "Google hasn't verified this app" screen because the app is yours alone: choose Advanced, then Go to Homegirl, and allow both mail and calendar.

Which account goes where:

| Spot in Homegirl | Use it for |
| --- | --- |
| Work | work inbox and Work calendar |
| Blacklight | Blacklight inbox and calendar |
| Home stuff | home and shopping inbox, Home calendar |
| Money stuff | personal main inbox, Personal calendar |
| Job search | job search inbox and calendar |

What the app can do with each account: read mail, mark it read, send the replies you write in the reply box, read your calendar and add events. It has no code that deletes or trashes mail. Disconnect any account from the same screen.

If one of your own-domain accounts refuses to connect, its Google Workspace admin settings are blocking outside apps. Allow Homegirl under Security, API controls in the Admin console.

## Coming next

- Photo and video uploads for Orders and Content.
- Asking Homegirl questions in What's tea, and talk-to-type.
- Live bank numbers on the Money page.

## How it is put together

| Path | What it is |
| --- | --- |
| `shell/app.html` | The dashboard page. Only sent to a signed-in session. |
| `public/shim.js` | Answers the page's `window.claude.use()` calls from this app instead of Claude. |
| `proxy.js` | The gate. Checks the login cookie on every request. |
| `lib/session.js` | Password check and signed cookie. |
| `lib/store.js` | Storage (Upstash Redis over REST) and wrong-password lockout. |
| `lib/google.js` | Google sign-in for each account and the locked-up connection keys. |
| `lib/tools.js` | Gmail and Calendar actions, in the shape the page expects. |
| `app/api/*` | Login, logout, data, Google connect, and mail and calendar routes. |
| `app/login` | The login screen. |

Personal data is never committed here. `homegirl-data*.json` is ignored by git on purpose.

## Run it locally

```
npm install
HOMEGIRL_PASSWORD="pick something long" npm run dev
```

## Assistants (ChatGPT, Solara, Claude and others)

One database, no second tracker.

- MCP server (Streamable HTTP): `/mcp`, signed in with OAuth. She sees an Allow screen and picks what it may do.
- REST: `/api/v1/...` with the same tokens, or an access key made on `/connections`.
- `/connections`: switch any assistant off, answer approval requests, read the change history.
- Rules live in `lib/records.js`: matching so nothing is duplicated, allowed fields, history, approvals.
  Assistants cannot delete, buy, pay or send. They can only ask.
