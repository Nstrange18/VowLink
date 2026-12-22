# VowLink Phase 6: production preparation

Date: 7 December 2026. Branch `codex/event-workspace-foundation`, local only.

These commits are not pushed:

- `46221ba` event workspaces and onboarding
- `c055d81` event management, per-event payments, redesign, dev safeguards
- `0e697c9` Paystack customer-paid fee fix, audit script, UX fixes

Nothing in this document has been run against production. No credential has been rotated, and Render, Vercel, Atlas and Paystack are unchanged.

## 1. What is committed

`0e697c9` contains 17 files and passed these checks:

- backend tests: 541/541
- payment integration tests (real local replica set): 13/13
- all integration tests: 45/45
- frontend tests: 263/263
- production build

Secret scan of the staged diff: no keys, connection strings or passwords. The only untracked file left is `docs/server-safeguards-phase-5c.patch`, an older working file that can be deleted.

**Merge note.** `origin/master` has six pricing-hotfix commits (#1–#3) that are not ancestors of this branch. Their content was carried into the branch by hand, so the pricing files matched master before the fee fix. A merge will report conflicts in three files: `server/routes/authRoutes.js`, `server/utils/planPricing.js` and `server/tests/plan-pricing.test.cjs`. The branch's version is the intended result in each. Resolve these locally and re-run the tests before opening the pull request.

## 2. Credential rotation (needs your approval; you do the provider steps)

### Where credentials live

- **Backend:** Render, on the API service.
- **Frontend:** Vercel (`vercel.json` builds `client/`). Vercel holds `VITE_API_URL`, `VITE_PUBLIC_SITE_URL` and `VITE_PAYSTACK_PUBLIC_KEY`.
- **Your laptop:** `server/.env` now holds only test or local values. The backup at `C:\VowLinkData\env-backup\server.env.before-local-db-20261206` still holds the old live values. Delete it once rotation is done.

### Order

Do the database first, then sessions, then payments, then the rest. Do it at a quiet hour; allow about an hour in total.

After each step, Render redeploys on its own when you click **Save, rebuild and deploy**. Check that `https://<api>/api/auth/pricing` responds and shows `checkoutConfigured: true`.

| # | Provider | What to do | Render variable(s) | Dependencies and side effects | Downtime |
|---|---|---|---|---|---|
| 1 | **MongoDB Atlas** | 1. Database Access → edit the app's database user → Edit Password → autogenerate. Better still, create a new user `vowlink-app-2026-12` with **readWrite** on the VowLink database, switch Render to it, then delete the old user. 2. Network Access: remove `0.0.0.0/0` if present. Render's free plan has no fixed outbound IPs, so if you must keep `0.0.0.0/0`, rely on the strong new password. | `MONGO_URI` | Changing a user's password drops that user's existing connections. A new user plus a switch avoids that. Only `MONGO_URI` changes. | New user then switch: none. Password change in place: a few seconds of errors until Render redeploys. |
| 2 | **JWT** (your own secrets) | Generate two new random values, at least 64 characters each. In PowerShell, run this twice: `[Convert]::ToBase64String((1..64 \| % {Get-Random -Max 256}))` | `JWT_SECRET`, `JWT_REFRESH_SECRET`; also add `WHATSAPP_USAGE_HASH_SECRET` (see right) | **Everyone is signed out once**, couples, event organizers and admins alike, and must sign in again. `WHATSAPP_USAGE_HASH_SECRET` currently falls back to `JWT_SECRET`. Set it to its own new random value at the same time. It only hashes phone numbers in the WhatsApp send ledger, and nothing looks old hashes up, so nothing breaks. | None, but forced sign-out. |
| 3 | **Paystack (live)** | Settings → API Keys & Webhooks → generate a new **live secret key**. If a new **live public key** is shown too, copy it. Keep the live webhook URL pointed at `https://<api>/api/auth/paystack/webhook`. | `PAYSTACK_SECRET_KEY` on Render; `VITE_PAYSTACK_PUBLIC_KEY` on Vercel (then redeploy Vercel) | The old key stops working immediately. Checkouts started in the few minutes before the switch may fail to verify on return. They are still settled by Paystack's webhook retries, which are signed with the current key, or by the owner reopening the plan page. Gift and WhatsApp-pack checkouts use the public key in the browser, so Vercel must be updated if it changed. | Up to the length of one Render redeploy for checkouts. Pick a quiet time. |
| 4 | **Paystack (test)** | Also regenerate the test secret key; the old one was in the same screenshot. | Your local `server/.env`, and the staging service once it exists | Local and staging only. | None |
| 5 | **Meta / WhatsApp Cloud API** | Business Settings → System Users → generate a new **permanent token** with `whatsapp_business_messaging` and `whatsapp_business_management`, then revoke the old one. App → Settings → Basic → **reset the App Secret**. Pick a new random webhook verify token, and update it in App → WhatsApp → Configuration (Verify and save). | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET` (or `META_APP_SECRET` / `FACEBOOK_APP_SECRET`, whichever is set), `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | The App Secret signs incoming WhatsApp status webhooks. Update Render first, then reset it in Meta, then verify the webhook. | Delivery-status webhooks may fail for a minute and are retried by Meta. Sends work as soon as the new token is on Render. |
| 6 | **Brevo** | SMTP & API → API Keys → create a new key and delete the old one. Also delete the old **MCP** key. | `BREVO_API_KEY` (and `BREVO_MCP` if it is used anywhere outside the app; the app code doesn't read it) | Transactional and wedding-day emails. | None if you add the new key before deleting the old one. |
| 7 | **SendGrid** | Delete the API key. The app no longer uses SendGrid. | Remove `SENDGRID_API_KEY` if it is still on Render | None | None |
| 8 | **Cloudinary** | Settings → API Keys → generate a new key pair, update Render, then deactivate the old pair. | `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (`CLOUDINARY_CLOUD_NAME` is unchanged) | Uploads and deletes. Existing image URLs keep working. | None if you add the new pair first. |
| 9 | **AI provider** | Create a new key at the provider and revoke the old one. | `AI_API_SECRET_KEY` (or `OPENAI_API_KEY`) | AI writing features only. | None |

**After rotation:**
- Delete the `.env` backup that holds the old values.
- In each provider, check recent activity: Atlas access logs, Paystack refunds and transfers, Meta message logs, Brevo sending logs.
- Tell me when you're done and I'll re-run the safety checks locally.

## 3. Staging, with genuine Paystack webhook delivery

Goal: a copy of the new backend reachable from the internet, using a separate database, test payments only, and no customer email.

| Piece | Setup |
|---|---|
| Database | A separate Atlas **project** (free M0 is enough; it is a replica set, so transactions work), with its own database user. Never point staging at the production cluster. |
| Backend | A second Render web service, `vowlink-api-staging`, deployed from `codex/event-workspace-foundation`. Root `server/`, start command `node server.js`. |
| Frontend | A Vercel **preview** deployment of the same branch, with `VITE_API_URL` set to the staging API and `VITE_PAYSTACK_PUBLIC_KEY` set to `pk_test_…`. |
| Paystack | Paystack has a separate **Test Webhook URL**. Set it to `https://vowlink-api-staging.onrender.com/api/auth/paystack/webhook`. Live mode and its webhook are untouched. |

Staging environment on Render:

```
NODE_ENV=staging
ALLOW_REMOTE_DEV_DATABASE=true          # allowed only because this is the separate staging cluster
MONGO_URI=<staging cluster URI>
PAYSTACK_SECRET_KEY=sk_test_<new>
EMAIL_DELIVERY=allowlist
EMAIL_ALLOWLIST=<your own address>      # or EMAIL_DELIVERY=log to send nothing
ENABLE_SCHEDULED_EMAILS=false
ALLOW_DEV_PAYMENT_BYPASS=false
EVENT_WORKSPACE_INVITATIONS_ENABLED=false
JWT_SECRET / JWT_REFRESH_SECRET / WHATSAPP_USAGE_HASH_SECRET = new values, different from production
PUBLIC_SITE_URL / CLIENT_URL / FRONTEND_URL / FRONTEND_URLS = the Vercel preview URL
WHATSAPP_*: leave unset (sends fail safely) unless testing with a Meta test number
CLOUDINARY_*: a separate staging folder or account, or leave unset
```

The startup guard still refuses `sk_live_` keys outside production, so staging can never charge real cards.

### Proving the webhook works

On the local machine, webhooks were only replayed. On staging, we prove that Paystack itself delivers them, and that each flow activates from the webhook alone:

1. **Event plan, webhook only.**
   - In browser A, sign in to staging as a synthetic test owner, create an event and start checkout.
   - Open the Paystack page in browser B, where you're not signed in, and pay with the Success test card.
   - The page Paystack redirects to can't verify the payment, because browser B isn't signed in. So only the webhook can activate the plan.
   - Expect: the plan shows as active in browser A. Paystack's **webhook log** for that transaction shows HTTP 200. The purchase record shows `activatedVia: "webhook"`.
2. **Event plan, normal path.** Pay in the same browser. Expect `activatedVia: "verify"` and a later webhook that is a harmless no-op (200, still one entitlement).
3. **Customer-paid fee.** Confirm the amount Paystack shows (for example ₦1,522.85) and that the plan activates.
4. **Declined card.** Expect the plan not to activate, and the payment shown as failed.
5. **Legacy flows,** each paid once with a test card, using a synthetic legacy wedding account:
   - account upgrade (Classic/Plus/Pro): tier changes once
   - honeymoon gift: gift recorded without the fee, and the fund increases by the gift amount only
   - WhatsApp send pack: sends added once
6. **Bad signature.** Send one unsigned POST to the webhook URL with curl. Expect 401.
7. Check the staging logs for `[EVENT PAYMENT] Rejected` lines. There should be none for valid payments.

I can write a step-by-step runbook, plus a small read-only script that prints the purchase or entitlement state for one payment reference on staging.

## 4. Production payment audit

### Safety review of `server/scripts/audit-paystack-activations.cjs`

- It reads only Paystack's transaction list, a GET request. It never calls charge, refund or transfer endpoints.
- Database access goes through a wrapper that allows only `find`, `findOne`, `countDocuments`, `aggregate` (without `$out` or `$merge`) and `distinct`. Any other call throws.
- Against a remote database it **refuses to run** unless the signed-in database user has no write privilege. It connects with index building and collection creation turned off.
- Output identifies each case by a 12-character hash of the payment reference and by internal record ids only. It contains no names, emails or phone numbers. Emails are used only inside lookups, never printed.
- **Fixed during this review:**
  - It now also flags a paid payment that was not applied when the event was later activated by a different payment, which is a double charge.
  - It now handles Paystack metadata delivered as a JSON string.
- **Known limits:**
  - Legacy upgrades are judged by comparing the account's current tier with the tier paid for, so a paid upgrade that was later superseded by a higher tier isn't flagged.
  - It needs the live secret key to list transactions, because Paystack has no read-only keys. Run it on your own machine, and clear the variable afterwards.

### Steps (you run these; I don't touch production)

1. **Atlas → Database Access → Add New Database User:**
   - authentication: password
   - name: `vowlink-audit-readonly`
   - role: **Specific privileges → `read` on the VowLink database only**
   - tick **Temporary user**, set to 6 hours
2. **Atlas → Network Access:** add your current IP as a **temporary** entry, set to 6 hours.
3. In PowerShell, run each line:

```powershell
cd C:\Projects\VowLink\server
```
```powershell
$env:MONGO_URI = "mongodb+srv://vowlink-audit-readonly:<password>@<cluster-host>/<database>?retryWrites=false"
```
```powershell
$env:PAYSTACK_SECRET_KEY = "<live secret key>"
```
```powershell
node scripts/audit-paystack-activations.cjs --from=2026-11-01 --out=C:\VowLinkData\paystack-audit.json
```
```powershell
Remove-Item Env:MONGO_URI, Env:PAYSTACK_SECRET_KEY
```

4. Send me the summary line and the JSON file. It contains only hashes and internal ids. I'll group the cases and propose a fix for each, such as activate, refund or no action, for you to approve one by one.

What gets flagged:

| Flow | Flagged when |
|---|---|
| Account upgrade | Paid successfully but the account is below the tier paid for (with `wouldPassFeeAwareCheck` showing whether the new logic would have accepted it), or no matching account was found |
| Event plan | Paid but not activated, paid twice for an already-active event, or no matching purchase record |
| Gift | Paid but not recorded, or recorded including the customer-paid fee |
| WhatsApp pack | Paid but the sends were not added |

## 5. Final release checklist

**Code and CI**
- [ ] Merge `origin/master` into the branch locally, resolve the three pricing-file conflicts in the branch's favour, then re-run backend, integration and frontend tests. *(I can do this.)*
- [ ] CI (`.github/workflows/ci.yml`) runs backend jest and frontend tests, lint and build, but **not** the `server/integration/*` replica-set tests. Run those locally before merging, or add a CI job. *(I can add the job.)*
- [ ] Push the branch, open a pull request, review it and check CI is green. *(Needs your approval.)*

**Database**
- [ ] No migration is needed. All changes are additive: new collections (`eventworkspaces`, `eventpurchases`, `evententitlements`, `workspaceinvitations` and related) and optional new fields on `users`. Existing documents are not rewritten.
- [ ] Mongoose builds the indexes at startup, and the new collections are empty, so the unique indexes can't conflict. After deploying, confirm in Atlas → Collections → Indexes that these exist:
  - `eventpurchases.reference` (unique)
  - `evententitlements.workspaceId` (unique)
  - `evententitlements.purchaseId` (unique)
  - the `eventworkspaces` partial unique indexes
- [ ] Atlas is a replica set, which the event payment transactions require. Already true.

**Render environment (production)**
- [ ] `NODE_ENV=production` (this switches on live email and the scheduler by default)
- [ ] `EVENT_WORKSPACE_INVITATIONS_ENABLED=false`, or unset; publishing stays off
- [ ] `EMAIL_DELIVERY` unset or `live`; `ENABLE_SCHEDULED_EMAILS` unset or `true`
- [ ] `ALLOW_DEV_PAYMENT_BYPASS` and `ALLOW_REMOTE_DEV_DATABASE` unset
- [ ] `PUBLIC_SITE_URL`, `CLIENT_URL`, `FRONTEND_URL`, `FRONTEND_URLS` and `ALLOWED_ORIGINS` set to the real site, which is used for the Paystack callback and CORS
- [ ] Rotated credentials from section 2 in place; `WHATSAPP_USAGE_HASH_SECRET` added
- [ ] Only one production instance runs the scheduler. The new atomic claim makes a second instance safe anyway.

**Payments**
- [ ] Staging webhook tests from section 3 passed
- [ ] Production audit (section 4) reviewed, with decisions recorded for each case
- [ ] Paystack live webhook URL is `https://<api>/api/auth/paystack/webhook`
- [ ] Decide whether the plan page should say "plus Paystack fee". Customers currently see ₦1,500 and are charged ₦1,522.85.

**Legacy regression (on staging, then a quick pass in production)**
- [ ] Existing wedding account: sign in, dashboard, guest list, invitation link, public RSVP, wishes, gallery
- [ ] Legacy upgrade, gift and WhatsApp-pack checkouts (staging, test cards)

**Rollback**
- Render → service → **Deploys → Rollback** to the current master deploy. Vercel → **Promote** the previous production deployment.
- Rolling back is safe for data: new collections and fields are ignored by the old code.
- **But after rollback:**
  - The old code goes back to the exact-amount check, so payments with customer-paid fees would be rejected again.
  - Event organizers who signed up after release can't use their events.
  - Event-plan webhooks are ignored. Purchases stay recorded and can be settled after a re-deploy.
- Keep the master deploy ID written down before releasing.

**Post-deployment smoke tests (production, no payments unless you authorize one)**
- [ ] `GET /` returns "Wedding invitation API is running"
- [ ] `GET /api/auth/pricing` shows prices 1500/2000/5000, `checkoutConfigured: true`, and `release` equal to the deployed commit
- [ ] Render log shows "MongoDB connected successfully (remote database)" and the scheduler start line, not "off"
- [ ] An existing legacy account signs in; the dashboard and a public invitation and RSVP page load
- [ ] A new events account can create an event and see the plan page; publishing shows as unavailable
- [ ] A password-reset email to your own address arrives
- [ ] Optional, needs your authorization: one real ₦1,500 Classic purchase on your own event. Confirm it activates once, the Paystack webhook log shows 200, and decide afterwards whether to refund it.

## 6. Commercial decisions still open

1. **Guest count.** Plans count *invitations* (Classic 20, Plus 100, Pro 500), not people. One invitation can allow several guests (plus-ones). Should the limit count invitations or the total allowed guests?
2. **Plan upgrades.** Moving Classic → Plus is currently blocked ("Plan changes are not available yet"). Should organizers be able to upgrade by paying the difference, and what happens to limits mid-event?
3. **Duplicate payments.** A second paid checkout for an already-active event is kept as "duplicate" for manual review. There is no refund or credit rule. Choose between: refund, apply as credit to another event, or upgrade.
4. **Refund policy** in general, for event plans, legacy upgrades, gifts and WhatsApp packs.
5. **Who pays the Paystack fee.** Currently customers do, about 1.5% plus ₦100 above ₦2,500. Decide whether to keep that, and if so, show it before checkout.
6. **Legacy accounts versus event plans.** A paid legacy account tier doesn't grant event-plan features. Should existing paying couples get a free event plan or a migration path?
7. **Publishing approval.** `EVENT_WORKSPACE_INVITATIONS_ENABLED` stays false until you approve publishing separately.
