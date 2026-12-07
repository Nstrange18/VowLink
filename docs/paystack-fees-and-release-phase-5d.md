# Paystack customer-paid fees, audit and release steps (Phase 5D)

Date: 7 December 2026. These are local changes only. Nothing has been committed, pushed, deployed or run against production.

## What was wrong

The Paystack account passes its processing fee to the customer. For Classic, Paystack charged ₦1,522.85: the ₦1,500 price plus a ₦22.85 fee. VowLink required the charged amount to equal the price exactly, so it rejected a correct payment. Nothing was activated.

The account-upgrade flow (`utils/planPricing.js`) has the same exact-amount check. The registry gift and WhatsApp send-pack flows were also affected:

- Gifts were rejected, or recorded with the fee included.
- WhatsApp send packs used a ±5% tolerance on the total charged.

## The fix

`server/utils/paystackAmount.js` splits a Paystack charge into the price and the fee, using Paystack's own `amount`, `requested_amount` and `fees`.

A charge is accepted only when one of these holds:

- **Business pays the fee:** `amount === requested_amount === price`.
- **Customer pays the fee:** all of the following are true:
  - `requested_amount === price`
  - `amount − requested_amount === fees`
  - the fee is within a sanity bound of 4.5% + ₦150, which is above Paystack's international card rate passed to the customer.

Everything else is rejected:

- an underpayment
- an excess that the fee doesn't explain
- a fee missing or malformed
- a `requested_amount` above the amount paid
- a fee larger than any Paystack fee

If a webhook arrives without fee details, the event payment is confirmed through Paystack's verify API before anything is decided.

These checks are unchanged:

- reference
- currency (NGN)
- status
- test/live mode
- customer email
- account
- event
- price signature
- pricing version

Idempotency is also unchanged. One transaction creates the purchase and the entitlement together, and any repeat delivery is a no-op.

Where it is used:

| Flow | File | Change |
| --- | --- | --- |
| Event activation | `services/eventPayments.js` | Price check is fee-aware. `paidAmountKobo` and `customerFeeKobo` are stored on the purchase. |
| Account upgrade (verify + webhook) | `utils/planPricing.js` | Signed and legacy prices are compared against the price portion. The signature is checked against the signed price. |
| Registry gift (verify + webhook) | `routes/authRoutes.js` | The gift amount is the price portion. The fee is never credited to the couple. |
| WhatsApp send pack (verify + webhook) | `routes/whatsappRoutes.js`, `routes/authRoutes.js` | The existing ±5% tolerance now applies to the price portion. |

Prices are unchanged: Classic ₦1,500, Plus ₦2,000, Pro ₦5,000.

## Real Paystack test-mode results

Conditions: local MongoDB (127.0.0.1:27027), `sk_test` key, `EMAIL_DELIVERY=log`. Paid with Paystack's test "Success" card.

| Plan | Checkout created | Customer paid | Fee | Result |
| --- | --- | --- | --- | --- |
| Classic | ₦1,500 | ₦1,522.85 | ₦22.85 | Active, 1 entitlement |
| Plus | ₦2,000 | ₦2,030.46 | ₦30.46 | Active, 1 entitlement |
| Pro | ₦5,000 | ₦5,177.67 | ₦177.67 | Active, 1 entitlement |

For each plan, two more verify calls and two correctly signed webhook replays changed nothing: there is still exactly one entitlement per event. Publishing stays off, because the publication feature flag is off. That flag was not changed.

## Read-only production audit

Script: `server/scripts/audit-paystack-activations.cjs`.

What it does:

- Lists successful Paystack transactions and runs `find()` queries only.
- Never writes, refunds, charges or activates anything.
- Identifies each case by a 12-character hash of the payment reference and by internal record ids. It shows no names, emails or phone numbers.

What it flags:

- account upgrades where the account is below the tier that was paid for
- event payments that were not activated
- duplicate event payments
- gifts that were not recorded, or recorded including the fee
- WhatsApp packs that were not applied

To run it against production, Allen does this himself, ideally with a **read-only** Atlas user:

```
cd server
set MONGO_URI=<read-only production URI>
set PAYSTACK_SECRET_KEY=<live secret key>
node scripts/audit-paystack-activations.cjs --from=2026-11-01 --out=paystack-audit.json
```

Review each flagged case in the Paystack dashboard before deciding on any manual activation or refund. The script decides nothing.

I tested it on the local database with the test key. It correctly flagged the one payment rejected this morning, before the fix.

## Credentials to rotate

These variables are in `server/.env` and the backup of the original `.env`, which held the live values that appeared in the screenshot. Rotate them at each provider, then update Render. Never paste the new values into chat or commit them.

| Priority | Variable(s) | Why |
| --- | --- | --- |
| 1 | `MONGO_URI` (Atlas database user password) | Full read/write access to customer data. Also restrict Atlas network access to Render. |
| 1 | `JWT_SECRET`, `JWT_REFRESH_SECRET` | Anyone holding these can sign in as any user. Rotating them signs everyone out once. |
| 1 | `PAYSTACK_SECRET_KEY` (live) | Can read transactions and issue refunds. Rotate it in Paystack → Settings → API Keys. |
| 2 | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Can send messages from the business number. |
| 2 | `BREVO_API_KEY`, `BREVO_MCP`, `SENDGRID_API_KEY` | Can send email as VowLink. SendGrid is no longer used, so delete that key. |
| 2 | `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | Can upload or delete media. |
| 2 | `AI_API_SECRET_KEY` | Billing abuse. |
| 3 | `VITE_PAYSTACK_PUBLIC_KEY` | Public by design. Paystack rotates it together with the secret key. |

## Release steps (not done; each needs Allen's go-ahead)

1. Review and commit these local changes on `codex/event-workspace-foundation`.
2. Rotate the credentials above and update Render's environment.
3. On Render, confirm these settings:
   - `NODE_ENV=production`
   - `EMAIL_DELIVERY` is unset or `live`
   - `ENABLE_SCHEDULED_EMAILS` is unset or `true`
   - `ALLOW_DEV_PAYMENT_BYPASS` is unset
   - the Paystack webhook URL points at `/api/auth/paystack/webhook`
4. Run the read-only audit against production and review the flagged cases.
5. Push, open a pull request, review and merge.
6. After deploying, make one small real purchase or a live-mode test. Confirm it activates once, and confirm the Paystack webhook delivery log shows 200.
7. Enabling event publishing is a separate decision; the feature flag stays off until then.
