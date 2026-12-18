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

- Every page from the original: Today, Mail, Money, Travel, Orders, Content, Calm, What's tea, brain dump, settings.
- The same look, day and night skins included.
- Login. Nothing on the site loads without it except the login screen itself.
- Saved data. Without storage connected, data is kept on the device you use. With storage connected, every device shows the same thing.

## Coming next

- Google sign-in for the five Gmail inboxes and the calendars (mail and calendar cards say so until then).
- Photo and video uploads for Orders and Content.
- Synced storage: connect Upstash Redis to this project from the Vercel Marketplace (Storage tab). It adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` on its own, and the first device you open after that moves its data up.

## How it is put together

| Path | What it is |
| --- | --- |
| `shell/app.html` | The dashboard page. Only sent to a signed-in session. |
| `public/shim.js` | Answers the page's `window.claude.use()` calls from this app instead of Claude. |
| `proxy.js` | The gate. Checks the login cookie on every request. |
| `lib/session.js` | Password check and signed cookie. |
| `lib/store.js` | Storage (Upstash Redis over REST) and wrong-password lockout. |
| `app/api/*` | Login, logout and data routes. |
| `app/login` | The login screen. |

Personal data is never committed here. `homegirl-data*.json` is ignored by git on purpose.

## Run it locally

```
npm install
HOMEGIRL_PASSWORD="pick something long" npm run dev
```
