# VowLink commercial policies (event plans)

Status: implemented locally on `codex/event-workspace-foundation`, December 2026. Not deployed. Items marked **Needs approval** are business decisions that the code either leaves to a person or implements with a default that should be confirmed before launch.

## 1. Guest limits

- A plan's limit counts **invited people**, not invitation links. Each invitation's party size (`allowedGuests`, 1 to 10) is added up across all active invitations. Revoked invitations do not count.
- Limits: Classic 20, Plus 100, Pro 500. While an event is unpaid, it can be prepared with up to 500 people.
- Enforced on the server, inside a transaction that locks the event:
  - adding an invitation
  - increasing a party size
  - publishing
  - choosing a plan at checkout (`PLAN_TOO_SMALL`)
- Lowering a party size, revoking an invitation and guests' own RSVP changes are never blocked.
- **Events already over their limit** (possible only for data created under the old per-invitation count) keep all their guests. Adding guests, increasing parties and first-time publishing are blocked until the owner upgrades or reduces the list. An already-published event stays published.

## 2. Upgrades

- The upgrade price is the difference between current plan prices:

  | Upgrade | Price |
  | --- | --- |
  | Classic → Plus | ₦500 |
  | Classic → Pro | ₦3,500 |
  | Plus → Pro | ₦3,000 |

- No downgrades. Choosing the current tier or a lower one returns `PLAN_ACTIVE`.
- **Historical pricing:** only plans bought at the current pricing version can upgrade in the app. A plan bought at earlier prices gets `UPGRADE_NEEDS_SUPPORT`, and the page tells the owner to contact support. No event-plan purchases exist under older prices today, so this is a safeguard for future price changes.
- **How an upgrade is paid and applied:** the same verified Paystack flow as activation.
  - The amount is set on the server and signed (HMAC), including `kind: "upgrade"` and `fromTier`.
  - The payment is verified, fee-aware and idempotent.
  - The entitlement's tier changes only if it is still `fromTier` (an atomic compare-and-set), and each upgrade is appended to `entitlement.upgrades`.
- Event data (guests, RSVPs, settings, publication) is untouched.
- If two upgrades are paid for the same starting plan, the first applies. The second is marked `duplicate` and flagged for review. It never grants anything.

## 3. Duplicate payments

- **No automatic refunds.** A payment that Paystack took but VowLink did not apply is flagged with an open review and a system note. This covers:
  - a second activation for an active event
  - an upgrade that raced another upgrade
  - a payment for an event that was deleted
  - a successful charge rejected for a mismatch
- Duplicate entitlements are impossible. There is one entitlement per event (a unique index), and upgrades use compare-and-set.
- **Admin reconciliation** (super admin only), under `/api/super-admin/event-payments`:
  - `GET /review?state=open|refund_approved|refunded|closed_no_refund` lists flagged payments, with refund guidance.
  - `POST /:reference/review` with `{ action, note, refundReference }` records a decision.
  - The actions are `open`, `note`, `approve_refund`, `record_refund` and `close_no_refund`.
  - Every action is appended to the purchase's review trail with the admin's id and time.
  - Decisions need a note. Recording a refund needs an earlier approval and Paystack's refund reference.
- **The server never calls Paystack's refund API.** A person issues the refund in the Paystack dashboard, then records it here.

## 4. Refund policy

Draft customer-facing wording (**Needs approval**, and legal review):

> You can ask for a refund of an event plan within 7 days of payment if the event has never been published. We verify each request before refunding. We will also refund accidental duplicate charges, and payments affected by a VowLink service failure, and we honour any rights you have under applicable consumer law. Registry and honeymoon gifts are covered by a separate policy.

What the code does:

- **Refund guidance** for admins is advisory; a person decides:
  - `within_7_days_unpublished`: the payment is under 7 days old and `firstPublishedAt` is empty.
  - `duplicate_charge`
  - `paid_not_applied`
  - `published` or `outside_window`: consider only for a service failure or a consumer-rights claim.
- The event records `firstPublishedAt` the first time it is published, and never clears it.
- **Recording a refund removes what the payment granted:**
  - For an activation, the event's plan is removed. The event becomes unpaid, and its data is kept.
  - For an upgrade, the plan reverts to the previous tier.
  - This is refused while the event is published, and while a later upgrade still applies (refund the latest first).
- **Online gifts** are separate. **Decided by the owner, 1 January 2027:** a gift is refunded only when the payment itself went wrong, for example a double charge or a wrong amount.
  - Guests see this before they pay, and couples see it in their Online gifts panel.
  - The code does not enforce it. A person issues the refund in the Paystack dashboard, and VowLink updates the couple's total from Paystack's refund notice. See [online-gifts-launch.md](online-gifts-launch.md).

**Needs approval:**
- Does the 7-day rule apply to upgrades as well as activations? The code treats each payment on its own date.
- Is the customer-paid Paystack fee refunded? Paystack refunds the transaction amount you choose. Decide whether this is the plan price or the full charge.
- The legal wording above, and where it is shown (pricing page, terms, receipt email).

## 5. Processing fees

- Unchanged: the customer pays Paystack's fee where the Paystack account passes it on. Paystack dashboard settings were not changed.
- Disclosed on:
  - the event plan page, both the plan cards and the upgrade section
  - the legacy billing page
  - WhatsApp send-pack purchases

  The disclosure reads: "Paystack may add a processing fee to this price. You will see the final amount on Paystack’s checkout before you pay."
- Payment checks accept the fee only when Paystack's `requested_amount + fees === amount`, within the existing bound. See `paystack-fees-and-release-phase-5d.md`.

## 6. Existing (legacy) customers

- Legacy entitlements are preserved. Account tiers, WhatsApp balances, gifts and legacy invitations are unchanged.
- **Nothing is granted automatically.** `server/scripts/assess-legacy-event-credits.cjs` is read-only:
  - It lists Paystack account-upgrade payments.
  - It refuses a database user that can write.
  - It identifies accounts by id only.
- It classifies each paid-tier account as one of:
  - `eligible_candidate`: paid via Paystack for its current tier, and owns no event plan.
  - `paid_above_account_tier`
  - `tier_above_paid`
  - `tier_without_payment_evidence`: an admin change or test bypass.
  - `already_has_event_plan`
- **Proposed mapping** (**Needs approval**): legacy Classic (`free`) → Classic event plan, Plus → Plus, Pro → Pro.

**Needs approval before any migration:**
- **What "active" means.** Legacy tiers have no expiry. The script reports whether the wedding date has passed, but does not decide on it.
- **Payment evidence.** Whether accounts upgraded by an admin without a Paystack payment qualify.
- **Higher historical prices.** Legacy customers paid ₦30,000 / ₦68,000 / ₦80,000 under older prices. Decide whether the credit should be one event at the mapped tier, or something else.
- **How a credit is granted.** It will need its own non-Paystack entitlement source, an audit record and an admin-only action. This is not built yet. Upgrades from a credited plan currently go to support.

## Not done here

Per instructions, none of the following was done:

- no push, merge or deploy
- no production data access
- no live refunds
- no credential rotation
- no change to Paystack settings

Public publishing stays off (`EVENT_WORKSPACE_INVITATIONS_ENABLED=false`).
