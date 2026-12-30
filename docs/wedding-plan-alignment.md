# One VowLink: plan corrections and aligning original weddings

18 December 2026, branch `codex/event-workspace-foundation`. Local only: synthetic accounts, the
local QA database, Paystack test mode with mocked responses. No production data was read or
changed, no payment was taken and no WhatsApp message was sent. Follows
`docs/wedding-plan-compatibility-audit.md` (R1 to R3 there).

## The three corrections

### 1. Pro's 100 included WhatsApp sends stay with the original wedding (done)

**What was wrong.** The wallet had one "used" counter, `whatsappCloudSendsUsed`, shared by the
original wedding's sends and every event's One-Send. Event usage counted the 100 included sends
of an original Pro plan, so those sends reached unrelated events, and once spent there was no way
to tell which kind of credit an event had used.

**What changed.**

- A second counter, `User.whatsappEventSendsUsed`, records event sends from now on. Nothing
  existing was rewritten: no balance, purchase or past send changed.
- Events draw only on purchased credits (`whatsappCloudExtraSends`). The atomic reservation checks
  `purchased used + this send <= purchased`, where purchased used = wedding sends beyond the 100
  complimentary + event sends.
- The original wedding spends its 100 complimentary sends first, then purchased credits. Its
  limit is still included + purchased minus both counters, so purchases stay account-wide.
- Each new event batch and send row records `creditPool: "purchased"`. Refunds and stale-batch
  recovery give the credit back to the same counter it came from. Batches from before this change
  (no `creditPool`) are refunded to the old shared counter, as they were charged.
- The One-Send page no longer shows an "Included" figure. When the original Pro plan still has
  complimentary sends, it says they stay with that wedding.
- The admin user page shows the split: purchased (any event) and complimentary (original wedding
  only). The admin overview balance subtracts both counters.

**Not changed, and why.** Sends a legacy Pro made from an event before today were taken from the
shared counter, which counts against the 100 complimentary first. They stay consumed (approved:
"preserve already-consumed credits"). See decision D1.

### 2. Original wedding upgrades pay only the difference (done)

| From | To | Price before | Price now |
|---|---|---|---|
| Classic (₦1,500) | Plus | ₦2,000 | **₦500** |
| Classic (₦1,500) | Pro | ₦5,000 | **₦3,500** |
| Plus (₦2,000) | Pro | ₦5,000 | **₦3,000** |
| Not yet bought | any | full price | full price |

How it is verified, all on the server:

- `legacyPlanQuote(tier now, tier wanted)` decides the price from the plan saved on the account,
  never from the browser. A plan already held gets no quote (409, nothing is charged).
- The checkout is signed with a new pricing version, `2026-12-18-upgrade-difference`, and the
  signature now includes the plan being upgraded from. A payment cannot be stretched to a bigger
  upgrade, given a different base plan, or retargeted. Signatures from older checkouts are
  unchanged and still honoured at their signed price.
- A new ledger, `LegacyPlanPurchase`, records every original-wedding plan payment from now on:
  reference (unique), kind, from and to plan, plan before and after, amount, how it was verified
  (callback or webhook) and the outcome. The callback and the webhook for the same payment apply
  it once. A repeat returns the recorded outcome.
- The plan is raised with a conditional update on the plan the decision was based on, so two
  payments arriving together cannot both apply. Plans only ever move up.
- When something does not match, the payment is recorded as `needs_review` with a reason, the
  customer is told a person will look at it, and **nothing is refunded or re-granted
  automatically**:
  - `already_held`: the account already had the plan.
  - `base_plan_not_held`: an upgrade price paid by an account that never had the base plan. Nothing
    is granted.
  - `paid_from_lower_plan`: the plan rose after checkout started. The plan is still granted.
  - `plan_changed_during_payment`: another payment changed the plan at the same moment.
- `GET /api/auth/upgrade/quote` gives the billing page the price for this account. The billing
  page shows "Upgrade from Classic for NGN 500. You only pay the difference" and refuses to open a
  checkout whose amount differs from what it showed.

**Historical records.** No payment, Paystack record or plan already held was changed. Payments
from before today have no ledger row; Paystack stays the evidence for them (see D2).

### 3. Original Classic limits and the single plan structure (investigated; nothing migrated)

Original Classic is still enforced as before (tests: one invitation link, refused at the second
with the Classic message; original Classic has no complimentary WhatsApp sends).

## Can the original wedding dashboard follow the unified plans?

The approved structure for everyone is Classic ₦1,500 for 20 people, Plus ₦2,000 for 100,
Pro ₦5,000 for 500. The original dashboard counts differently:

| | Original wedding today | Unified events |
|---|---|---|
| What is counted | invitation links, and invitations that have replied | people (each guest's party size) |
| Classic | 1 link, 20 replies | 20 people |
| Plus | 100 links, 100 replies | 100 people |
| Pro | 500 links, 500 replies | 500 people |
| Party size on a link | not limited by the plan | counts towards the people limit |

What this means in practice:

- **Classic**: one link can take one reply, so the "20 RSVPs" can never be reached. The real
  limit is the party size set on that one link, which the plan does not cap. A Classic couple can
  set a link for 60 guests.
- **Plus and Pro**: a couple with 100 links, each for 2 people, has 200 people under "Plus". The
  unified Plus would allow 100.

So applying people limits to existing weddings would take away allowance some customers already
use. The dashboard has no people limit anywhere today; it would need one added.

## Proposal (needs your approval before any of it is built)

**P1. One price list everywhere, now (display only, no limits change).** The original billing
page already sells at the unified prices; it would describe the plans with the unified words
(20, 100, 500 people). Existing weddings keep everything they have.

**P2. "Keep what you have" for existing weddings (compatibility layer, no data migration).**
For accounts with an original plan, the limit becomes the greater of their original allowance
and the unified people limit. Nothing already sent is revoked; only new links or larger party
sizes past the greater limit would be blocked. A couple's existing guests, invitations, replies
and payments stay untouched.

**P3. New original-dashboard purchases use people limits.** From an agreed date, a Classic, Plus
or Pro bought for the original wedding is counted in people like events, with the same
difference-only upgrades. Weddings bought before keep P2.

**P4. Optional later move of the original wedding into Your events.** Each legacy wedding already
has a hidden compatibility workspace. Moving the customer there for good would be a data
migration and needs its own plan and a backup; it is not proposed now.

Trade-offs that cannot be avoided:

- Under P2, two couples on "Plus" can have different real allowances, depending on when they
  bought. The page would say "Your original plan's limits are kept".
- Under P3, a new original Classic would allow 20 people across up to 20 links instead of 1 link
  of any size. Some couples would see that as less, others as more.
- Customers who paid the pre-cutover prices (₦30,000, ₦68,000, ₦80,000) now upgrade for the same
  difference as everyone else. They paid more for the plan they hold; nothing is refunded.

## Checking real accounts before any change

`server/scripts/assess-legacy-plan-alignment.cjs` is read-only (find, count and aggregate only;
against a remote database it refuses any user that can write). For each original wedding it
reports the plan, links, people invited, replies and people attending, whether that fits the
unified people limit, the complimentary sends left, and how many event sends were taken from the
shared counter before today. It names no one: an internal id and a short hash only.

On the local QA database: 3 original wedding accounts, 2 fit the unified limits, 1 has no paid
plan, 0 historical event sends on the wedding counter. Production needs the same run with a
read-only database user before P2 or P3 are decided.

## Decisions (approved 19 Dec 2026)

D1: keep used sends spent. D2: back-fill from Paystack later, not blocking launch. D3: original
weddings keep whichever allowance is bigger (built). D4: the same upgrade difference for
everyone. The people-based cutover date is still unset.


- **D1. Past event sends by original Pro accounts.** They used the 100 complimentary sends. Keep
  them consumed (current, recommended), or re-attribute them to purchased credits, which would
  give complimentary sends back to the wedding and reduce the purchased balance. The script counts
  how many accounts and sends this affects.
- **D2. Payments from before the ledger.** Optionally back-fill `LegacyPlanPurchase` from Paystack
  with a read-only report first and an approved, idempotent insert after. Nothing depends on it
  today.
- **D3. P1 to P3 above.** Recommended: P1 and P2 now, P3 from a date you choose, P4 not now.
- **D4. Customers on pre-cutover prices.** Keep the same difference for everyone (current), or
  treat them as having paid for a higher tier. The second changes entitlements and needs a
  per-customer review.
