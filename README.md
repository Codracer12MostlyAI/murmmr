# Murmur

A full-stack, real-time chat app with servers, channels, DMs, friends, voice channels, and
**Chorus**, an optional premium tier with **Amplify** server boosts.

- **Murmur**: the app. Logo: a speech bubble holding a sound wave. Theme: "Lagoon" (deep slate with a sea-green brand colour and coral alerts).
- **Chorus**: the premium tier (Chorus Basic / Chorus). Badge: a shimmering gem.
- **Amplify**: server boosts that unlock levels 1–3 for a whole server.

## Tech stack

| Layer | Tech |
| --- | --- |
| Frontend | React 19, Vite, TypeScript, Tailwind CSS v4, Zustand, React Router |
| Backend | Node.js, Express 5, Socket.io, Zod validation, express-rate-limit, Helmet |
| Database | Prisma ORM: SQLite locally, PostgreSQL in production |
| Auth | Email + password (bcrypt), JWT sessions |
| Voice | WebRTC peer-to-peer mesh with Socket.io signaling |
| Payments | Stripe Checkout, webhooks, and Customer Portal (test mode) |
| Files | Pluggable storage layer: local disk now, S3 stub ready |

## Features

- **Layout:** server rail, channel sidebar, chat, and a member list you can hide. On mobile the sidebars become slide-out drawers.
- **Accounts:** sign up, log in, log out, avatar, display name, username, bio, custom status.
- **Presence:** online, idle (set automatically after 5 minutes), do not disturb, and invisible, updated in real time.
- **Servers:**
  - Create, rename, set an icon or banner, delete, and leave.
  - Invite links with expiry and usage limits, plus a custom invite link at Amplify level 3.
- **Channels:**
  - Text and voice channels, grouped into collapsible categories.
  - Drag-and-drop reordering, channel topics.
- **Messages:**
  - Send, edit, delete, reply, emoji reactions, and Super Reactions.
  - @user, @role, @everyone/@here and #channel mentions.
  - Markdown: bold, italic, underline, strike, inline code, code blocks, spoilers, quotes, headings and lists.
  - Link previews (fetched with SSRF protection), image and file attachments, stickers, pinned messages.
- **Message history:**
  - Infinite scroll upward, with consecutive messages from the same author grouped.
  - Date dividers, a "NEW" marker, jump-to-message, and a jump-to-present button.
  - Optimistic sending with retry.
- **DMs:** one-on-one and group DMs (up to 10 people).
- **Friends:**
  - Send, accept, decline and cancel requests, and block users.
  - Online, All, Pending and Blocked tabs.
- **Roles and permissions:**
  - Owner, admin and custom roles with colours, ordered in a hierarchy.
  - 15 permission flags (manage channels, kick, ban, delete messages, mention everyone, and more). Every one is enforced on the server.
- **Notifications:**
  - Unread and mention badges on servers, channels and DMs, plus an unread count in the tab title.
  - Browser notifications and synthesized sounds, all respecting do not disturb.
- **Search:** server-wide message search with `has: file / image / link` filters.
- **Settings:** account, profile, appearance (dark/light), notifications, keybinds, Chorus, and gifts & boosts.
- **Voice:**
  - Mesh WebRTC: see who's in each channel, with speaking indicators and mute/deafen.
  - Screen share (HD for Chorus), with bitrate set by the server's boost level.
- **Keyboard shortcuts:**
  - <kbd>Ctrl/⌘+K</kbd> quick switcher, <kbd>Alt+↑/↓</kbd> switch channels.
  - <kbd>Ctrl/⌘+Shift+M</kbd> mute, <kbd>Ctrl/⌘+Shift+D</kbd> deafen.

### Chorus (premium)

| Perk | Free | Chorus Basic | Chorus |
| --- | --- | --- | --- |
| File uploads | 10 MB | 50 MB | 500 MB |
| Message length | 2,000 | 2,000 | 4,000 |
| Servers you can join | 100 | 100 | 200 |
| Custom emoji and stickers everywhere | — | ✓ | ✓ |
| Badge and "member since" | — | ✓ | ✓ |
| Animated avatar, profile banner, theme colours | — | — | ✓ |
| HD screen share (1080p60) | — | — | ✓ |
| Super Reactions | — | — | ✓ |
| Server boosts included | — | — | 2 |

Every limit is checked on the server (see `shared/constants.ts` and `server/src/premium.ts`).
When a free user hits a limit, the API returns an error code (`UPLOAD_TOO_LARGE`,
`MESSAGE_TOO_LONG`, `PREMIUM_EMOJI`, …) and the client shows an upsell popup.

**Amplify levels.** Boosts add up per server:

| Level | Boosts | Emoji slots | Uploads for everyone | Voice | Extras |
| --- | --- | --- | --- | --- | --- |
| 1 | 2 | 100 | 25 MB | 128 kbps | Animated icon |
| 2 | 7 | 150 | 50 MB | 256 kbps | Server banner |
| 3 | 14 | 250 | 100 MB | 384 kbps | Custom invite link |

**Gifting.** Buy a month for a friend. The gift link (`/gift/CODE`) shows up as a
card in DMs with a **Claim** button.

## Project structure

```
murmur/
├── shared/constants.ts        # permissions, tiers, limits, boost levels (used by both sides)
├── server/
│   ├── prisma/schema.prisma   # data model (portable across SQLite and Postgres)
│   ├── prisma/seed.ts         # demo users, server, channels, messages, emoji
│   ├── scripts/               # DB provider switcher, end-to-end smoke test
│   └── src/
│       ├── index.ts           # Express app, security headers, static client
│       ├── realtime.ts        # Socket.io: presence, typing, read state, voice signaling
│       ├── routes/            # auth, users, servers, messages, social, billing
│       ├── storage/           # storage driver interface + local disk + S3 stub
│       └── premium.ts …       # tiers, boosts, permissions, link previews
└── client/
    └── src/
        ├── store/             # Zustand store + socket event wiring
        ├── lib/               # API, socket, markdown, emoji, WebRTC voice
        ├── components/        # rail, sidebars, chat, voice, modals, settings
        └── pages/             # auth, invite/gift pages, app layout
```

## Run it locally

You need **Node.js 20 or newer**.

```bash
npm install
```

```bash
npm run setup
```

```bash
npm run dev
```

Open http://localhost:5173. `npm run setup` copies `.env.example` to `server/.env`,
creates the SQLite database and seeds demo data.

**Demo accounts** (password `password123`), with one-click buttons on the login page:

| User | Notes |
| --- | --- |
| `alice` | Owner of *Murmur Lounge*, has Chorus, and her 2 boosts put the server at level 1 |
| `bob` | Moderator, has Chorus Basic |
| `carol`, `erin` | Members |
| `dave` | Free user with a pending friend request to Alice. Good for testing upsells |

To test real time, use two different browsers (or one private window) logged in as two users.

Other scripts:

```bash
npm run seed          # wipe and re-seed the database
```

```bash
npm run typecheck     # type-check server and client
```

```bash
npm run test:smoke    # end-to-end API + socket checks (needs the API running and a fresh seed)
```

```bash
npm run build && NODE_ENV=production JWT_SECRET=dev npm start   # production build on :3001
```

## Environment variables

Defined in `.env.example` (copy to `server/.env`).

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | yes | `file:./dev.db` (SQLite) or `postgresql://…`. The provider is picked automatically. |
| `JWT_SECRET` | prod | Secret for signing session tokens. |
| `JWT_EXPIRES_IN` | no | Session length, default `7d`. |
| `APP_URL` | no | Public URL for Stripe redirects. Defaults to `RENDER_EXTERNAL_URL` on Render. |
| `CORS_ORIGIN` | dev | Vite dev origin, default `http://localhost:5173`. |
| `PORT` | no | API port, default `3001`. Render sets this for you. |
| `STORAGE_DRIVER` | no | `local` (default). `s3` is stubbed. |
| `UPLOAD_DIR` | no | Where local uploads go, default `server/uploads`. |
| `STRIPE_SECRET_KEY` | no | Stripe **test** secret key (`sk_test_…`). Empty means simulated billing in dev. |
| `STRIPE_WEBHOOK_SECRET` | with Stripe | Signing secret for `/api/billing/webhook` (`whsec_…`). |
| `STRIPE_PRICE_*` | no | Use your own price ids. Otherwise prices are created on first use by lookup key. |
| `ALLOW_SIMULATED_BILLING` | no | `true` enables simulated billing in production (demo deploys only). |
| `ICE_SERVERS_JSON` | no | JSON array of STUN/TURN servers for voice. |
| `SEED_DEMO` | no | `true` seeds demo data at startup if the database is empty. |

## Stripe (test mode)

Without `STRIPE_SECRET_KEY`, billing runs in **simulated mode**: subscribing, buying
boosts and buying gifts activate instantly, which is handy for development. To use real
Stripe Checkout in test mode:

1. In the [Stripe dashboard](https://dashboard.stripe.com/test/apikeys), with **Test mode** on, copy the secret key into `STRIPE_SECRET_KEY`.
2. Forward webhooks locally with the [Stripe CLI](https://stripe.com/docs/stripe-cli):
   ```bash
   stripe listen --forward-to localhost:3001/api/billing/webhook
   ```
   Put the printed `whsec_…` in `STRIPE_WEBHOOK_SECRET` and restart the API.
3. Enable the [Customer Portal](https://dashboard.stripe.com/test/settings/billing/portal) in test mode. To allow plan switching there, add the auto-created "Chorus" and "Chorus Basic" products.
4. Pay with the test card **`4242 4242 4242 4242`**, any future expiry date, any CVC, and any postcode. Use `4000 0025 0000 3155` to test 3-D Secure.

Products and prices ("Chorus", "Chorus Basic", "Amplify Server Boost") are created
automatically on first checkout, using the lookup keys `murmur_<plan>`.

Webhook events handled: `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
and `customer.subscription.created / updated / deleted / paused / resumed`. Together these
activate, renew and cancel plans, sync boost slots and mark gifts as paid. Subscription state is
stored in the `Subscription` table, and each user's tier is cached on `User.subTier` / `subUntil`
with a one-day grace period.

## Deploy to Render

1. Push this repo to GitHub or GitLab.
2. In Render, choose **New → Blueprint** and select the repo. `render.yaml` creates:
   - `murmur-db`: PostgreSQL.
   - `murmur`: a Node web service that builds the client and serves it together with the API and WebSockets.
3. When prompted, fill in `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, or leave them empty. Billing then runs in simulated mode (see the plan notes below).
4. Open `https://<your-app>.onrender.com` and log in with a demo account (password `password123`).
5. Optional: add a Stripe webhook endpoint at `https://<your-app>.onrender.com/api/billing/webhook`, with the events listed above. Paste its signing secret into `STRIPE_WEBHOOK_SECRET`.

What happens on deploy:

- **Build:** `npm ci --include=dev && npm run build`. This switches Prisma to the PostgreSQL provider, generates the client and builds the frontend.
- **Start:** `npm start`. This runs `prisma db push` to sync the schema, then starts the server.
- **First boot:** `SEED_DEMO=true` seeds the demo data while the database is empty.

Plan notes:

- The blueprint uses Render's **free** plans, so deploying costs nothing.
  - Free web services sleep after ~15 minutes without traffic. The first visit after that takes about a minute, and open chats reconnect automatically.
  - Free web services have no persistent disk, so uploaded files (avatars, attachments, custom emoji) disappear on each deploy or restart. Messages and accounts are kept, because they live in Postgres.
  - Render's free Postgres databases expire after a limited time (see Render's current free-tier terms). Upgrade the database before relying on it.
- **Persistent uploads:** in `render.yaml`, set the web service `plan` to `starter` and uncomment the `disk` block and `UPLOAD_DIR`. Or implement the S3 driver in `server/src/storage/s3.ts`.
- **Billing on the demo deploy:** `ALLOW_SIMULATED_BILLING=true` lets anyone try Chorus without paying while no Stripe key is set. Set it to `false` once you add real Stripe test keys.

## Architecture notes and limits

- **Real time.** Each user's sockets join `user:<id>`, plus `server:<id>` for every server they belong to. Message, reaction, typing, presence, voice and layout events go to those rooms.
- **Optimistic UI.** The client attaches a `nonce` to each sent message, and the server echoes it back so the client can swap the pending message for the real one.
- **Single instance.** Presence and voice state live in memory. To run several instances you would need the Socket.io Redis adapter and a shared presence store.
- **Voice.** A peer-to-peer mesh works well for about 6 people. Larger rooms would need an SFU such as LiveKit or mediasoup. Behind strict NATs, set a TURN server in `ICE_SERVERS_JSON`.
- **Database.** Schema changes are applied with `prisma db push`, because the same schema serves SQLite and Postgres. For a team setup, switch to Postgres everywhere and use `prisma migrate`.
- **Security.**
  - bcrypt password hashes, rate limits on authentication and all API routes, and per-socket event rate limits.
  - Zod validation on every input, plus permission and role-hierarchy checks on every action.
  - Uploaded non-media files are served as downloads with `nosniff`, and link previews refuse private network addresses.

---

Murmur and Chorus are original names and designs created for this project.
