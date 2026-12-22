# Original wedding plans and per-event plans: compatibility audit

18 December 2026, branch `codex/event-workspace-foundation`. Local only: synthetic accounts on the
local QA database, simulated Paystack test checkouts, no production data, no real payments.

## How the two models are kept apart

| | Original wedding (legacy) | Universal events |
|---|---|---|
| Account | `accountMode` unset | `accountMode: "events"` (new sign-ups), or a legacy account creating events |
| Plan lives on | `User.tier` (unpaid, free = Classic, plus, pro) | `EventEntitlement`, one per event (`workspaceId` unique) |
| Bought with | `couple_upgrade` checkout, `/api/auth/upgrade/*`, signed price | `event_activation` checkout, `/api/events/:id/payments`, signed per event |
| Upgrades | Full price of the new tier, never downgrades (`retainPurchasedTier`) | Price difference only, never downgrades |
| Limits | Classic 1 invitation link and 20 RSVPs, Plus 100, Pro 500 | Classic 20 people, Plus 100, Pro 500 (people incl. party sizes) |
| Dashboard | `/admin/dashboard` | `/events/:id` |
| WhatsApp | Pro only, account wallet | One-Send needs the event's Pro plan, same account wallet |

The compatibility workspace created for every legacy wedding (`dataSource: "legacy_user"`,
`entitlementPolicy: "legacy_account"`) is never listed under Your events, cannot be bought for, and
has no universal features (`featureAccess` returns unsupported). New events are created with
`entitlementPolicy: "none"` and only gain a plan from a verified purchase for that event.

## The five scenarios (run against the local API with synthetic accounts)

1. **A legacy wedding organizer signs in.** They land on Your events, which shows an "Existing
   wedding" tile linking to `/admin/dashboard`. Their dashboard, invitations, RSVPs and billing are
   unchanged and `User.tier` is untouched. Fixed here: the tile now names their original plan
   ("Plus plan") so it is clear where that purchase lives.
2. **A new organizer creates a wedding.** It is a universal event in free preparation. Legacy
   pages redirect them to Your events, and the server refuses legacy APIs for events accounts
   (403 `EVENT_TOOLS_UNAVAILABLE`). Publishing needs this event's own plan.
3. **An existing organizer creates another wedding.** It is a new universal event with no plan.
   Their legacy Plus does not apply to it, and their original wedding is unchanged.
4. **Someone with a paid original wedding creates a birthday or conference.** Same as 3: no plan
   is inherited, and nothing of the new event appears in the original dashboard.
5. **Plan changes.** Event Classic cost ₦1,500, the upgrade to Plus cost ₦500 (the difference), and
   buying Plus again was refused (409, nothing charged). The legacy tier stayed Plus throughout.
   Raising the legacy tier to Pro changed no event plan. Another account reading this event's plan
   got 404.

No customer loses a paid plan, pays twice for the same event entitlement, or gains an event plan
from another event or from the original wedding. Three things need a decision; they touch
entitlements or prices, so nothing was changed.

## Risks that need your decision

**R1. A legacy Pro's 100 included WhatsApp sends reach every event.** `eventIncludedSends` counts
the 100 sends included with legacy Pro for events too. A legacy Pro sees "100 included" on the
WhatsApp page of every event, even one with no plan, and can spend them on One-Send for any event
that has its own Pro plan. Bought extra sends are meant to be account-wide; the included 100 were
part of the wedding plan.
*Proposal:* events use bought sends only (`eventIncludedSends` returns 0), and the legacy wedding
keeps its 100. No stored record changes. Because both experiences share one "used" counter, a
legacy Pro who already sent from an event would need a small reconciliation: count past event
sends from `WhatsAppEventSend` and make sure the change never shows a negative balance or takes
back sends already made. Until you decide, the current behaviour stays as it is, and the Your events
note now says WhatsApp credits stay on the account.

**R2. Original-plan upgrades charge the full new price.** A legacy Plus customer (₦2,000) pays
₦5,000 more to reach Pro, ₦7,000 in all; an event upgrade from Plus to Pro costs ₦3,000.
*Proposal:* price legacy upgrades as the difference between current tier prices, with the
`fromTier` signed into the checkout as event upgrades already do. Customers who paid the
pre-cutover prices (₦30,000, ₦68,000, ₦80,000) would be treated as having paid at least the
current price of their tier. No historical record changes; only new checkouts.

**R3. Same plan names, different allowances.** Original Classic is 1 invitation link and 20 RSVPs;
event Classic is 20 people, both ₦1,500. This is not a billing error, but a customer comparing the
two could feel short-changed.
*Proposal:* keep the original limits (no migration) and label them "Original Classic / Plus / Pro"
on the legacy billing page.

Lower risk, noted only:

- The local test-payment shortcut (`MOCK-` references, only when the dev bypass is enabled) sets
  the tier directly and could downgrade; production never runs it.
- The legacy webhook looks up a user by email when `userId` is missing. For plan upgrades the
  signature check still requires the user id, so this cannot apply a plan to the wrong account.
- An event bought at the earlier price cannot self-upgrade and points the customer to support.

## Changes made in this round (display and routing only)

- Your events: the original wedding tile shows the original plan, and the note now reads "Each
  event has its own plan, so a new event never inherits a plan from another event or your original
  wedding. WhatsApp credits stay on your account." (The old note said balances stay with the
  wedding, which was not true for WhatsApp credits.)
- Published invitations keep their artwork: see "Artwork compatibility" in
  `docs/invitation-design-library.md`.
