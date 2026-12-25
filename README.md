# Futsal Manager

A web app for running a regular futsal group. An admin schedules matches and records who played, the
app splits the cost, and every player has a running balance they can top up.

Built with Next.js 15 (App Router), React 19, TypeScript, PostgreSQL, Prisma, NextAuth and Tailwind
CSS 4 with shadcn/ui.

## Features

**Players**

- Sign in with Google
- See upcoming and past matches, current balance and full transaction history
- Request a top-up after paying by bKash, bank transfer or cash
- Get an email when a match is settled or a top-up is approved
- Install the app on a phone (PWA with an offline page), in light or dark mode

**Admins**

- Schedule matches, including ones already played, and delete any that are not settled yet
- Settle a match: pick the players, add guests, and the cost is split per head
- Approve or reject top-up requests
- View every player's balance and transactions
- Email selected players, or remind those with a negative balance

## How it works

1. An admin creates a match and, after it is played, enters the total cost and who came.
2. Each player is charged `round(total / heads) × (1 + their guests)`.
3. The charges are written as transactions, and each affected balance is recalculated.
4. Players top up by sending money outside the app and submitting a request. Approving it adds a
   credit transaction.

### Design notes

- **Balances come from a ledger.** Every debit and credit is a `Transaction` row. `User.balance` is a
  cached total, recalculated from the full history in the same database transaction as the change
  (`lib/balance.ts`).
- **Money changes happen once.** Settling a match and approving a top-up check the current state inside
  the update itself, so repeated or simultaneous requests can't charge or credit anyone twice
  (`lib/settlement.ts`, `lib/fundRequests.ts`).
- **Settling a match is batched.** Rows are written in bulk and all balances are updated in one SQL
  statement, because each query is a network round trip to the database.
- **Emails go through a database queue.** Jobs are stored in `EmailQueue` and sent after the response
  using Next.js `after()`, so admins don't wait on SMTP. Each run sends
  everything that is due. Failed or interrupted jobs are picked up by a later run, up to three
  attempts in total (`lib/queue.ts`).
- **The service worker is versioned per deploy**, so installed apps pick up new releases.

## Getting started

You need Node.js 22.13+, pnpm 11, a PostgreSQL database and a Google OAuth client.

```bash
git clone https://github.com/arnob918/futsal-manager.git
cd futsal-manager
pnpm install
```

Copy `.env.example` to `.env` and fill it in. **Never commit `.env`.**

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection used by the app |
| `DIRECT_URL` | Yes | Direct (non-pooled) connection used for migrations |
| `NEXTAUTH_URL` | Yes | App URL, e.g. `http://localhost:3000` |
| `NEXTAUTH_SECRET` | Yes | Session signing key, e.g. from `openssl rand -base64 32` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Yes | Google sign-in |
| `EMAIL_ADDRESS`, `APP_PASSWORD` | For email | Gmail address and app password |
| `EMAIL_FROM` | For email | Sender shown on emails |
| `APP_URL` | No | Address used for links in emails; on Vercel it defaults to the production domain |
| `ADMIN_EMAIL_LIST` | No | Comma-separated addresses notified of top-up requests |
| `CRON_SECRET` | In production | Protects `/api/queue/process`, which is open if this is unset |
| `PAYMENT_BKASH_*`, `PAYMENT_BANK_*` | No | Payment details shown to players; unset methods are hidden |
| `BETA_MODE` | No | Set to `off` to let search engines index the site |

In the Google Cloud console, add `http://localhost:3000/api/auth/callback/google` as an authorised
redirect URI. Then create the tables and start the app:

```bash
pnpm migrate:deploy
pnpm dev
```

### Make yourself an admin

New accounts are regular users. Sign in once, then run:

```bash
node --env-file=.env scripts/make-admin.mjs you@example.com
```

Sign out and back in for the new role to take effect.

## Scripts

| Command | Purpose |
|---|---|
| `pnpm dev` | Start the development server |
| `pnpm build` / `pnpm start` | Build and run for production |
| `pnpm lint` / `pnpm typecheck` | Run ESLint / check types |
| `pnpm test` | Run the tests |
| `pnpm migrate:deploy` | Apply database migrations |
| `pnpm gen:icons` | Regenerate the PWA icons |

## Testing

`pnpm test` runs the unit tests. The tests that settle matches and approve top-ups need PostgreSQL and
are skipped unless `TEST_DATABASE_URL` is set. **They delete all data in that database**, so they only
accept a local one. Create an empty database, then:

```bash
export TEST_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/futsal_test"
DATABASE_URL=$TEST_DATABASE_URL DIRECT_URL=$TEST_DATABASE_URL pnpm migrate:deploy
pnpm test
```

CI runs everything on each pull request and push to `main`.

## Project structure

```
app/(actions)/   server actions: matches, top-ups, emails
app/admin/       admin screens
app/dashboard/   player home
app/funds/       top-up requests and transaction history
app/matches/     match history
app/api/         auth, top-up approval and email queue endpoints
components/      shared UI
lib/             auth, balances, email, queue and formatting
prisma/          schema and migrations
tests/           unit and database tests
```

## Deployment

The app runs on Vercel. Set the same environment variables there and run `pnpm migrate:deploy`
against the production database. Failed or interrupted emails are only
retried the next time the queue runs, so call `/api/queue/process` on a schedule with the header
`Authorization: Bearer <CRON_SECRET>`.

## License

[MIT](LICENSE)
