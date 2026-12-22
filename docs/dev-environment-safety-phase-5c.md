# Development environment safety (Phase 5C audit)

Date: 5 December 2026. This was a read-only audit. Nothing was changed in `server/`, `.env` files, credentials, or the scheduler.

## What the local setup connects to today

| Setting | Local value type | Risk |
| --- | --- | --- |
| `server/.env` `MONGO_URI` | `mongodb+srv://` Atlas cluster (the live database) | Any local experiment reads and writes real customer data. |
| `server/.env` `PAYSTACK_SECRET_KEY` | `sk_live_…` | A checkout from `localhost:5173` charges a real card. |
| `client/.env` `VITE_PAYSTACK_PUBLIC_KEY` | `pk_live_…` | The local web app opens the live Paystack checkout. |
| `BREVO_API_KEY`, `SENDGRID_API_KEY` | live keys | Local code paths can email real people. |
| Cloudinary, WhatsApp Cloud API, AI keys | live keys | Uploads go to the live media account; WhatsApp sends would be real. |
| `NODE_ENV` | not set | Neither the "development" nor the "production" guards in the code switch on. |

Good news: both `.env` files are git-ignored and have never been committed. The keys did appear in a screenshot, so rotate them: Paystack, Brevo, SendGrid, Cloudinary, WhatsApp, the AI key, and the Atlas database user's password.

## How the wedding-day congratulations email runs

`server/server.js`, inside `app.listen`:

1. Connects to `MONGO_URI`.
2. Calls `checkWeddingDaysToday()` immediately, then every 12 hours with `setInterval`.
3. If Atlas fails, it silently falls back to `mongodb://127.0.0.1:27017/vowlink` and starts the same job there.

`server/services/weddingDayEmails.js` finds users with a `weddingDate` and no `weddingEmailSent` flag. For each wedding that is "today" (local or UTC date), it sends the email through Brevo and then sets `weddingEmailSent = true`.

The job has no environment switch. So:

- Every `nodemon` restart on a laptop runs it straight away against the live database, using the live email key.
- A laptop can send a couple's real congratulations email. It then marks it sent, so production never sends its own.
- Two running servers (a laptop plus production, or two production instances) can both read the same user before either saves the flag. That couple gets the email twice.
- The silent fallback to a local database hides an outage, and the job keeps running against whatever database it reaches.

## Proposed separation

| | Development (laptops) | Staging | Production |
| --- | --- | --- | --- |
| Database | Local MongoDB or the `event-local-qa` harness; or a separate Atlas **dev** cluster | Separate Atlas cluster or project, with its own database user | Production cluster; its database user is reachable only from the hosting provider's IPs |
| Paystack | `sk_test` / `pk_test` only | `sk_test` / `pk_test` | `sk_live` / `pk_live`, stored only in the host's secret store |
| Email | Delivery off (log only) | Allowlist: only team addresses receive mail | Live |
| WhatsApp, Cloudinary, AI | Off, or test numbers and a dev Cloudinary folder or account | Test number, staging folder | Live |
| Scheduled jobs | Off | Off by default; on for an explicit test | On, single runner |
| `NODE_ENV` | `development` | `staging` (or `production` with `APP_ENV=staging`) | `production` |

Live keys should never sit in a laptop `.env`. Keep one `.env.example` per environment that lists the key names without values.

## Recommended code safeguards (need Allen's go-ahead, since they touch `server/`)

1. **Scheduler flag.** Run `checkWeddingDaysToday` only when `ENABLE_SCHEDULED_EMAILS=true`. The default is off, so a laptop never sends.
2. **Atomic claim before sending.** Use `findOneAndUpdate({ _id, weddingEmailSent: { $ne: true }, weddingEmailClaimedAt: null }, { $set: { weddingEmailClaimedAt: now } })` before sending, so two servers can never send the same email twice. Clear the claim if the provider rejects the email.
3. **Email delivery mode.** Add `EMAIL_DELIVERY=log | allowlist | live` in `services/transactionalEmail.js`. Default to `log` outside production.
4. **Startup guard.** Outside production, refuse to start if `PAYSTACK_SECRET_KEY` starts with `sk_live` or `MONGO_URI` points at the production cluster host.
5. **No silent fallback in production.** Exit with an error instead of switching to `127.0.0.1`. Allow the fallback only in development.

Until these land, the safest way to work locally is the isolated harness: from `server/`, run `node scripts/event-local-qa.cjs --port-offset=110`. It never loads `.env` or `server.js`, uses a throwaway local replica set and a fake Paystack, and sends nothing.
