# Wedding / Birthday event management — Phase 4B

> **Superseded in part by [Phase 4C](event-payments-phase-4c.md):** gated tools
> now depend on each event's own paid plan, and the `EVENT_WORKSPACE_PREMIUM_QA`
> switch described below was removed. Pro is now ₦5,000.

Local synthetic QA only. Nothing in this phase was committed, pushed, merged,
deployed or migrated, and no real payment, email or WhatsApp message was sent.
Phase 4A boundaries in [event-management-release-qa.md](event-management-release-qa.md)
still apply: new events use `dataSource:workspace` and `entitlementPolicy:none`,
and public access stays behind `EVENT_WORKSPACE_INVITATIONS_ENABLED`.

## What was added

| Area | Owner tool (`/events/:id/...`) | Guest-facing | Availability for new events |
| --- | --- | --- | --- |
| Schedule / program | `schedule`: up to 20 ordered items, start/end time, location, description. Wedding presets (Ceremony, Reception…) and Birthday presets (Cake and candles…) | "Order of the day" / "Party program" | Included |
| FAQ | `faq`: on/off, up to 10 Q&As using the legacy wedding FAQ limits and validator | Accessible accordion (reused `FAQSection`) | Included |
| Wish wall | `wishes`: on/off, approval required by default, approve/hide | Approved wishes under the organizer's guest name | Included |
| Gift details | `gifts`: note plus optional bank transfer details (display only) | "Gifts" section when enabled | Included |
| Manual WhatsApp | Guests list: optional WhatsApp number, "WhatsApp invite" / "WhatsApp reminder" open the organizer's own WhatsApp | none (phones are never public) | Included |
| Gallery | `gallery`: JPEG/PNG/WebP ≤ 5 MB, magic-byte checked, 15 photos, per-event Cloudinary folder | Photo carousel | **Gated** |
| QR check-in | `check-in`: usher PIN, entry QR per confirmed guest, owner check-in/undo, live counts | Entry pass on the invitation; `/event-check-in/:token`; `/event-check-in/staff?event=` | **Gated** |
| Seating | `seating`: tables (2–20 seats, round/long), seat/unseat invitations | Table name shown to ushers | **Gated** |
| WhatsApp Cloud API sends | not adapted | — | **Decision required** |
| In-app cash gifts (Paystack) | not adapted | — | **Decision required** |

Gating lives in `server/utils/workspaceFeatures.js`. "Gated" tools return
`403 FEATURE_NOT_AVAILABLE` and the owner UI shows an explanation with no action
buttons. `EVENT_WORKSPACE_PREMIUM_QA=true` unlocks gated tools for synthetic QA
and tests only; it is ignored whenever `NODE_ENV=production`. "Decision required"
tools stay unavailable even in QA because no implementation exists.

### Data and safety notes

- New content lives on `EventWorkspace` (`schedule`, `faq`, `wishes`, `gallery`,
  `gifts`, `checkInPinHash` (select:false), `checkInPinUpdatedAt`). Legacy
  compatibility records reject these fields. Content saves are revisioned (409 on
  stale tabs) and owner-scoped through the existing `editableEvent` check.
- `WorkspaceInvitation` gained `checkInToken` (partial unique index), check-in
  state/history, an owner-only `phoneNumber`, and manual-share timestamps.
  Legacy `Invitation` tokens and `/check-in/:token` links are untouched; a legacy
  token is rejected by the workspace endpoint and vice versa.
- `RSVP` gained an optional `wishStatus` used only by workspace responses. A new
  or edited message returns to `pending`; an unchanged resubmission keeps its status.
- Check-in runs inside the existing RSVP transaction helper with a conditional
  update, so concurrent scans produce one entry. Only current "Yes" responses
  with a party above zero are eligible. Usher tokens are bound to the event and the
  PIN version, so changing or clearing the PIN signs every usher out. PIN attempts
  are rate limited (10 per 15 minutes per IP).
- Seating moves an invitation between tables in one transaction and rechecks
  capacity, so concurrent seating cannot overfill a table. Seats needed = the
  confirmed party, or the full allowance while awaiting a reply; declined = 0.
- Gallery uploads reuse the existing Cloudinary configuration through
  `services/mediaStorage.js`; deletion uses the storage ID recorded at upload,
  never a client-supplied URL. Capacity is enforced atomically and over-limit
  uploads are removed from storage.
- Manual WhatsApp: VowLink sends nothing. Reminders are allowed only for guests
  without a response, before the RSVP deadline, at most once per 24 hours
  (atomic); invitations have a 2-minute double-click guard.
- Public payloads are allowlisted: no IDs, storage keys, phones, emails, PIN data
  or moderation state. Guest-typed names never appear on the wish wall.

## Commercial audit and decision matrix

Current legacy wedding entitlements (account-level `User.tier`):

| | Classic (`free`) | Plus | Pro |
| --- | --- | --- | --- |
| Invitation links / RSVP responses | 1 link / 20 responses | 100 / 100 | 500 / 500 |
| Gallery photos | 0 (locked) | 5 | 15 |
| Guest QR check-in | no | yes (PIN) | yes + staff search/undo |
| Seating chart | no | no | yes |
| WhatsApp Cloud API sends | no | no | yes, 100 included + paid packs |
| Bulk import | no | yes | yes |
| Gift/bank details | yes | yes | yes |

Prices: `origin/master` charges ₦1,500 / ₦2,000 / ₦3,000. The unmerged branch
`codex/pricing-hotfix-2026-11-23` contains commit `a375c68` that sets **Pro to
₦5,000**, which conflicts with the approved ₦3,000. This feature branch still has
the pre-hotfix prices and must be brought up to date with `master` before
release. No billing file was changed in Phase 4B.

### Recommendation (not implemented)

1. **One purchase = one event.** A new event starts unpaid: owners can prepare
   everything but cannot publish. Paying activates that event only. Existing
   legacy purchases stay on the original wedding and never transfer.
2. **Same ladder for Wedding and Birthday** at launch, mirroring the legacy limits
   above with per-guest links: Classic 20 guest invitations, Plus 100, Pro 500.
   RSVP edits stay allowed at the limit, as they are today.
3. **Included on every paid event:** schedule/program, FAQ, wish wall, gift
   details, manual WhatsApp sharing, Minimalist/Floral templates.
4. **Plus adds** gallery (5 photos) and QR check-in with usher PIN.
   **Pro adds** gallery (15), usher search mode, seating and WhatsApp Cloud API.
5. **WhatsApp Cloud API** needs a per-event credit ledger (for example 100 included
   on Pro plus the existing paid packs), not the legacy account balance.
6. **In-app cash gifts** need an approved payout owner and reconciliation flow
   before they are offered on new events; keep bank-detail display only until then.
7. **Birthday specifics:** no seating, registry or wording differences are needed
   beyond what is built; revisit pricing only if Birthday demand differs.

### Decisions needed before production publishing

| # | Decision | Recommended default |
| --- | --- | --- |
| 1 | Correct Pro price (₦3,000 on master vs ₦5,000 in hotfix commit) | Confirm one value, then merge master into this branch |
| 2 | Events per purchase | One event per purchase |
| 3 | Guest/RSVP limits per plan for new events | Legacy ladder: 20 / 100 / 500 |
| 4 | Is publishing free or paid | Paid; drafting stays free |
| 5 | Which plans unlock gallery, check-in, seating | As in recommendation 4 |
| 6 | WhatsApp Cloud API credits for new events | Per-event ledger, Pro only |
| 7 | Cash gifts for new events | Not yet; display bank details only |
| 8 | Birthday price differs from Wedding | Same ladder at launch |

Implementing the chosen rules needs a verified purchase-to-event mapping (Paystack
metadata with the workspace ID and pricing version), a workspace entitlement
record read by `featureAccess`, and limit checks in guest creation and RSVP.

## Local QA

From `server/`: `node scripts/event-local-qa.cjs --port-offset=110` (API 5167, web
5300). The harness enables publishing and gated tools for synthetic data, stores
gallery uploads in a temp folder, and seeds for each event a schedule, FAQ, a
moderated wish wall, one confirmed guest with an entry QR, and usher PIN `246810`.
URLs and IDs are printed at startup and change on every run.

Run the new integration suite with
`node --test integration/event-features-replica.test.cjs` (7 tests, real replica
set, no external connections).

Known environment limit: on the development PC the temporary `mongod` was killed
twice under memory pressure (other dev servers running), which made the local
API hang until the harness was restarted. Run suites one at a time.
