# Event payments, entitlements and publishing — Phase 4C

Local synthetic QA only. Nothing was committed, pushed, merged or deployed, no
live payment was processed and production publishing stays off
(`EVENT_WORKSPACE_INVITATIONS_ENABLED` is still false unless explicitly set).
The rules below are implemented as a locally testable policy, pending final
business approval.

## Pricing reconciliation

- `origin/master` now contains `a375c68` and its merge `18bc3b1` (#3): Classic
  ₦1,500, Plus ₦2,000, **Pro ₦5,000**, pricing version `2026-11-23-pro-5000`.
  Checkouts signed under the earlier `2026-11-23` version (Pro ₦3,000) and the
  pre-cutover legacy amounts are still honoured by `planPaymentMatches`.
- This branch was cut before the pricing work. The 8 files that master changed
  for pricing were brought into the **working tree only** (no commit, merge or
  staging): 7 copied verbatim from `origin/master` (they had no branch edits) and
  `server/routes/authRoutes.js` 3-way merged with `git merge-file` (no conflicts).
  The working tree now matches master's pricing exactly. A real merge/commit
  still needs approval.
- Event plans read prices from the same `server/utils/planPricing.js`, so the
  legacy billing page, `/api/auth/pricing`, `/api/events/plans` and Paystack
  amounts can never disagree. Currency is NGN only.

## Commercial rules implemented (server-enforced)

| | Unpaid (draft/prep) | Classic ₦1,500 | Plus ₦2,000 | Pro ₦5,000 |
| --- | --- | --- | --- | --- |
| Publish guest links / accept RSVPs | No | Yes | Yes | Yes |
| Guest invitations (active, not revoked) | up to 500 for preparation | 20 | 100 | 500 |
| Schedule, FAQ, wish wall, gift/bank details, templates, manual WhatsApp | Prepare | Yes | Yes | Yes |
| Gallery photos | — | — | 5 | 15 |
| QR entry passes + usher PIN check-in | — | — | Yes | Yes |
| Usher search mode, seating | — | — | — | Yes |
| WhatsApp Cloud API, Paystack cash gifts | Disabled for new events | | | |

- One verified purchase activates one event (`EventEntitlement`, unique per
  workspace). Wedding and Birthday use the same plans. Draft creation keeps the
  existing five-draft limit.
- Guest limits are checked inside a transaction that first locks the event, so
  concurrent creations cannot overrun the plan (tested with parallel requests).
- Publishing needs `EVENT_WORKSPACE_INVITATIONS_ENABLED=true`, an active plan for
  that event, and a guest list within the plan. Public invitation and RSVP also
  re-check the plan.
- New RSVPs count against the plan; editing an existing RSVP is never blocked.
- Gallery uploads, check-in, usher search and seating check the plan on every
  request (UI locks are only explanations).
- Bulk import is not offered for new events (no workspace import exists yet).
- Legacy wedding purchases, tiers, credits, gifts and balances are untouched.
  New events never inherit them.

## Paystack activation

Endpoints (owner session required):

- `GET /api/events/plans`: catalog, prices, pricing version.
- `GET /api/events/:id/plan`: plan, usage, recent payments.
- `POST /api/events/:id/payments` `{ tier }`: creates an `EventPurchase`
  (reference, workspace, plan, amount, pricing version, account email) and
  initializes Paystack with metadata `paymentType: event_activation`, workspace,
  purchase, account, plan, pricing version and an HMAC price signature. The
  client never sends an amount. The callback returns to `/events/:id/plan`.
- `POST /api/events/:id/payments/:reference/verify`: owner + event scoped.
- Webhook: the existing signed `/api/auth/paystack/webhook` routes
  `event_activation` payments to the same idempotent handler and leaves legacy
  payment types unchanged.

Activation requires Paystack `success` plus an exact match on reference,
amount (the signed amount recorded at checkout), currency NGN, test/live mode,
customer email, workspace, purchase, account, plan, pricing version and price
signature. Outcomes:

| Situation | Result |
| --- | --- |
| Still processing / abandoned | stays pending; "Check again" re-verifies |
| Paystack failed | `failed`, nothing activated, owner can buy again |
| Wrong amount, currency, mode, customer, metadata or signature; reversed | `rejected`, nothing activated |
| Verify and webhook (or repeated webhooks) arrive together | one activation (transaction on the purchase) |
| Second paid checkout for an already-active event | `duplicate`, recorded for manual review, never moved to another event |
| Reference used on another event or by another account | 404, nothing changes |

No upgrade, refund or credit-transfer rule exists. A second checkout for an
active event is refused (409).

## Tests (synthetic, no network)

- `integration/event-payments-replica.test.cjs` (12): prices; all three plans for
  Wedding and Birthday; pending then concurrent duplicate webhooks + verify;
  failed / wrong amount / wrong currency / wrong mode / wrong customer / forged
  signature / unsigned webhook; cross-event and cross-account misuse; double
  paid checkout; guest-limit race (6 parallel creations, 2 seats left);
  oversized list cannot buy Classic; RSVP edits at the limit; legacy
  `couple_upgrade` webhook still upgrades only the legacy account.
- Phase 4B suites updated to grant real event entitlements instead of the old
  QA switch (`EVENT_WORKSPACE_PREMIUM_QA` was removed).
- Frontend `EventPlan.test.jsx` (7): plan comparison with server prices,
  checkout hand-off, too-small plans disabled, pending → confirmed, failed,
  publish, dashboard/locked-tool links.

## Local QA

From `server/`: `node scripts/event-local-qa.cjs --port-offset=110`. It prints
two **unpaid** events (`.../plan`) for the checkout journey plus a paid Pro
wedding and Plus birthday. "Paystack" is a local test checkout page on the API
port (Pay successfully / Decline / Leave processing). Paying sends a signed
webhook through the real webhook route before returning to VowLink.
Sign in as `journey-qa@example.test` / `EventsLocalOnly123!`.

To try real Paystack **test mode**, run the normal server with an `sk_test_…`
key and point the Paystack test webhook at `/api/auth/paystack/webhook`. This was
not done here because no test key is configured on this machine.

## Release blockers

1. Approval to commit this work and integrate it with `master` (master's pricing
   files are applied in the working tree only).
2. A real Paystack test-mode run with Allen's `sk_test_` key, including the
   webhook URL on a staging server.
3. Business sign-off on the open decisions below, then switching
   `EVENT_WORKSPACE_INVITATIONS_ENABLED` on in production.
4. New collections/indexes (`eventpurchases.reference` unique,
   `evententitlements.workspaceId` unique, `workspaceinvitations.checkInToken`
   partial unique) are created by Mongoose on startup; confirm this is
   acceptable or create them in a reviewed production step.
5. An owner for reviewing `duplicate`/`rejected` payments (no refund rule exists).
6. Existing legacy behaviour worth reviewing separately: the webhook signature is
   computed over the re-serialized JSON body (`req.rawBody` is captured but not
   used), and the legacy `MOCK-` verify bypass is disabled only by `NODE_ENV`.

## Open business decisions

- "Guests" are counted as invitations (each may hold up to 10 people), matching
  the legacy per-link/response limits. Confirm, or switch to counting people.
- Unpaid preparation cap of 500 invitations (Pro size). Plans smaller than the
  prepared list cannot be bought.
- No upgrades (for example Classic → Plus) for new events yet.
- What happens to a `duplicate` second payment (refund, credit, or manual).
