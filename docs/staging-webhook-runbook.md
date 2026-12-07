# Staging runbook: real Paystack webhook delivery

**Purpose.** Prove that Paystack's own servers deliver signed webhooks to VowLink, and that each payment flow activates exactly once from the webhook alone. Local tests could only replay webhooks.

**Rules for staging:**
- test keys only
- a separate database
- no customer email
- publishing stays off

## 0. One-time setup (Allen)

1. **Atlas:** create a new **project** called `vowlink-staging`.
   - Add a free M0 cluster. It is a replica set, so transactions work.
   - Create a database user `vowlink-staging-app` with readWrite on `vowlink_staging`.
   - Create a second user `vowlink-staging-reader` with **read** on `vowlink_staging`. The checker uses this one.
2. **Render:** create a new Web Service called `vowlink-api-staging`.
   - Repo: this one. Branch: `codex/event-workspace-foundation`. Root directory: `server`.
   - Build command `npm ci`, start command `node server.js`.
   - Environment variables:

   ```
   NODE_ENV=staging
   ALLOW_REMOTE_DEV_DATABASE=true
   MONGO_URI=<vowlink-staging-app URI for vowlink_staging>
   PAYSTACK_SECRET_KEY=sk_test_<newly rotated test key>
   EMAIL_DELIVERY=allowlist
   EMAIL_ALLOWLIST=<your own address>
   ENABLE_SCHEDULED_EMAILS=false
   ALLOW_DEV_PAYMENT_BYPASS=false
   EVENT_WORKSPACE_INVITATIONS_ENABLED=false
   JWT_SECRET=<new random, staging only>
   JWT_REFRESH_SECRET=<new random, staging only>
   WHATSAPP_USAGE_HASH_SECRET=<new random, staging only>
   PUBLIC_SITE_URL=<Vercel preview URL>
   CLIENT_URL=<Vercel preview URL>
   FRONTEND_URL=<Vercel preview URL>
   FRONTEND_URLS=<Vercel preview URL>
   ```

   Leave every `WHATSAPP_*` and `CLOUDINARY_*` variable unset. The startup guard refuses `sk_live_` keys outside production.
3. **Vercel:** open the preview deployment for the branch. Set these preview-only variables, then redeploy the preview:
   - `VITE_API_URL=https://vowlink-api-staging.onrender.com/api`, matching the format of the production value
   - `VITE_PUBLIC_SITE_URL=<preview URL>`
   - `VITE_PAYSTACK_PUBLIC_KEY=pk_test_…`
4. **Paystack** (Test mode toggle ON): go to Settings → API Keys & Webhooks and set **Test Webhook URL** to `https://vowlink-api-staging.onrender.com/api/auth/paystack/webhook`. Do not touch the Live Webhook URL.
5. Check the deployment from your machine:

```powershell
cd C:\Projects\VowLink\server
```
```powershell
node scripts/payment-state-check.cjs --api=https://vowlink-api-staging.onrender.com
```

Expect:
- `apiReachable: true`
- `pricesMatchApproved: true` (₦1,500 / ₦2,000 / ₦5,000)
- `checkoutConfigured: true`
- `release` equal to the deployed commit

For the payment checks below, set these variables in the same PowerShell window:

```powershell
$env:MONGO_URI = "<vowlink-staging-reader URI>"
```
```powershell
$env:PAYSTACK_SECRET_KEY = "sk_test_<test key>"
```

The checker refuses live keys, and for a remote database it refuses any user that can write.

## 1. Event plan, activated by the webhook alone (the key test)

1. In **browser A**, sign in to the staging site as a synthetic owner, for example `staging-owner+1@example.com`. Paystack refuses `.test` addresses.
2. Create a wedding event, open **Plan & publishing**, and click **Continue to checkout for Classic**.
3. Copy the `checkout.paystack.com/...` address from browser A, close that tab, and open the address in **browser B**, where you're not signed in to staging.
4. Pay with the **Success** test card.
   - Paystack redirects browser B to the plan page. That page can't confirm the payment because browser B isn't signed in.
   - So only Paystack's webhook can activate the plan.
5. Wait 30 seconds, then reload the plan page in browser A.

**Pass if all of these hold:**
- Browser A shows **Your plan is active – Classic**.
- `node scripts/payment-state-check.cjs --reference=<reference>` reports:
  - `activatedVia: "webhook"`
  - `entitlementsForEvent: 1`
  - `verdict: "OK: activated once"`
  - `feePaidBy: "customer"`, if fees are still passed on
- **Paystack Dashboard → Transactions → this payment → Webhook / Logs** shows the `charge.success` delivery with **HTTP 200**.

The reference is in browser B's address bar after the redirect, as `reference=vowlink-event-…`.

## 2. Event plan, normal path, plus retries

1. Create a second event and pay in the same browser.
2. The plan should activate on return, with `activatedVia: "verify"`.
3. In Paystack, open the transaction and **resend the webhook** if the dashboard offers it.
4. Run the checker again. Expect `entitlementsForEvent: 1` and no second activation.

## 3. Declined and abandoned payments

1. Start a checkout on a third event and choose **Declined**. Expect the plan to stay inactive and the payment to show as failed.
2. Start another checkout and close the Paystack window without paying. Expect no plan.
3. On the plan page, check whether any amount appears as pending.

## 4. Legacy flows (use a synthetic legacy wedding account on staging)

| Flow | How | Pass if the checker says |
|---|---|---|
| Account upgrade | Billing → choose Plus, pay with the Success card | `OK: account at or above paid tier` |
| Honeymoon gift | Open the couple's public invitation → give ₦5,000 → pay | `OK: recorded once, fee excluded`, and the fund rose by ₦5,000, not by ₦5,000 plus the fee |
| WhatsApp send pack | Pro account → buy the smallest pack | `OK: applied once`, and the send count rose once |

For each flow, also repeat the browser-B trick from step 1, paying without being signed in. This proves the webhook-only path.

## 5. Security checks

- Run `curl -X POST https://vowlink-api-staging.onrender.com/api/auth/paystack/webhook -H "Content-Type: application/json" -d "{\"event\":\"charge.success\",\"data\":{}}"`. Expect **401 Invalid signature**.
- The Render logs should show no `[EVENT PAYMENT] Rejected` lines for valid payments.
- No email should arrive anywhere except your allowlisted address.

## 6. Record the results

For each test, note:
- the reference hash (the checker prints `ref`)
- the verdict
- whether Paystack's webhook log showed 200

Then send the notes to Claude. When everything passes, the payment part of the release checklist is done.

## Cleanup

- Remove the `MONGO_URI` and `PAYSTACK_SECRET_KEY` variables from your terminal: `Remove-Item Env:MONGO_URI, Env:PAYSTACK_SECRET_KEY`.
- Staging can stay up for future releases. Suspend the Render service when not in use. Keep the Test Webhook URL pointed at staging, since local development can't receive webhooks anyway.
