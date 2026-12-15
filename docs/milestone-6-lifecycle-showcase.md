# Milestone 6: Event lifecycle, platform integration and showcase acceptance

Branch: `codex/event-workspace-foundation`. Local commits only. Nothing was pushed, merged or deployed. No production data, live credentials, real payments or real messages were used. Irreversible deletion is not active anywhere, and production publishing and marketplace flags stay off.

## 1. Event lifecycle and retention

### States

The state is worked out from the facts every time, not stored as a label, so it cannot drift.

| State | When | Guests | Organizer |
| --- | --- | --- | --- |
| Draft | Setup not finished, or not published | Links do not open | Full editing |
| Published | Ready, paid and published | Open links and reply | Full editing |
| Postponed | Organizer postponed it (new date, or "to be announced") | See a postponement notice and can still reply | Full editing; "Back on" with a date |
| Cancelled | Organizer cancelled it | See a cancellation notice; replies, event-day entry, payments and WhatsApp sends are off | Can read, export, archive, repeat |
| Completed | The event day has ended in the event's own timezone | Can open their invitation; replies are closed | Can read, export, archive, repeat |
| Archived | 30 days after the end, or archived early by the organizer | Link shows "This event has ended" (HTTP 410) | Read-only; can export, restore or ask for deletion |
| Original wedding | Accounts on the original wedding platform | Unchanged | Unchanged; never enters retention |

Recurring events use **Repeat this event**: a new draft with the same details, design, schedule and FAQ, but its own guest list, replies, photos and plan. Occurrences are linked by a series id. Each occurrence pays for its own plan.

### Retention policy (as agreed)

| Step | When | Automatic? |
| --- | --- | --- |
| Notice: "your event will be archived" | 7 days before archiving | Yes, in-app notice to the organizer (dry run or apply mode) |
| Archive | 30 days after the event ends (or after cancellation) | Yes in apply mode; reversible |
| Notice: guest details will be removed | 14 days before day 90 | Yes, in-app notice |
| Guest details removal due | 90 days after the end | **No.** Listed as due; removal is dry-run only |
| Notice: photos will be removed | 14 days before day 180 | Yes, in-app notice (only if the event has photos) |
| Photo removal due | 180 days after the end | **No.** Listed as due; removal is dry-run only |
| Early deletion request | Organizer asks from Status & data | Admins are notified; nothing is removed automatically |

Safeguards:

- Restoring an archived event gives 30 days before it can be archived again.
- Events with an open report or an admin restriction are put **on hold**: nothing is due for them until the case is closed.
- Postponed events with no new date never start the clock.
- Payment records (plans, upgrades, WhatsApp packs, ledgers), WhatsApp opt-outs and the admin audit log are never touched.
- Removal itself (`clearGuestData`, `clearMedia`) is double-guarded: it is refused unless `ALLOW_RETENTION_DELETION=true` **and** `NODE_ENV` is not `production`. In production it is always refused, whatever the flag says. The admin API also needs `events.moderate`, an archived event and a typed confirmation. When it runs (only in tests so far), guest names become "Guest 1, 2…", phones and emails are cleared, and counts, replies and payments stay.
- The job is off by default (`EVENT_LIFECYCLE_JOBS=off`). `dry_run` only reports. `apply` sends notices and archives. No mode deletes.

### Where it shows

- **Organizer:** new **Status & data** page in each event (postpone, cancel, back on, archive, restore, repeat, download all data as JSON, ask for or withdraw early deletion, and a timeline of the retention dates). The overview shows a banner and the events list shows a state chip. Postponed events with no date no longer count down.
- **Guests:** postponed, rescheduled and cancelled notices on the invitation; the date reads "New date to be announced" when there is none; archived links show "This event has ended".
- **Super Admin:** event filters for every state; each event shows its lifecycle dates, deletion requests and a cleanup preview (counts and what is kept). Platform has a lifecycle panel to preview any date and to run notices and archiving now (audited). Support can preview but not run.

## 2. End-to-end browser journeys (local QA site, synthetic accounts)

All journeys ran in Chrome against the isolated QA site (web 5300, API 5167, local replica set). Payments use the local test checkout; WhatsApp uses the simulator.

| Journey | Steps | Result |
| --- | --- | --- |
| Organizer | Sign up → create a community event → set up → customise invitation and upload artwork → import 4 guests from CSV and add 1 → pay Plus in test mode → publish (QA only, with confirmation) → share a guest link | **8/8 passed** |
| Guest | Open the personal link without an account → RSVP yes for two → see the QR entry pass → organizer sees the reply → register through the open registration link | **5/5 passed** |
| Pro WhatsApp | Select 3 guests → check credits → buy 100 test credits → simulated One-Send → review statuses (1 delivered, 2 failed and refunded, balance down by exactly 1) | **5/5 passed** |
| Vendor | Existing organizer switches workspace → creates and fills the business profile → logo, cover, 3 portfolio photos → submits → Super Admin approves → starts the free 30-day listing → appears in public search → receives an inquiry | **8/8 passed** |
| Super Admin | Overview → suspend and reactivate an organizer (with reasons) → inspect an event and its retention (cleanup preview is dry-run; removal refused with 403) → review a vendor → resolve a vendor report and an event report → payment detail and audit history → lifecycle preview and run | **7/7 passed** |
| Support | 7 read-only pages answer 200 and show no change buttons; 7 changes (suspend, restrict, lifecycle run, cleanup, moderation, audit, platform) answer 403 and change nothing | **2/2 passed** |

## 3. Cross-system checks

| Check | Result |
| --- | --- |
| Event isolation | Another organizer gets 404 on 6 read routes and on adding a guest |
| Role permissions | See Super Admin and Support journeys |
| Payment safeguards | Publishing an unpaid event: 402 `PLAN_REQUIRED`. Forged Paystack webhook: 401. Payment on a cancelled event: refused |
| Vendor visibility | Pending vendors are not in public search; their page answers 404 |
| Guest privacy | A guest's invitation contains only their own details; admin event pages show counts only |
| Media persistence | All 22 stored images still load after two harness restarts |
| Sign-ins across restarts | Refresh tokens issued two days earlier still work after restarts (signing keys are kept per QA port) |
| Error notifications | Errors use Sonner toasts and dialogs; no browser `alert`/`confirm` appeared in any journey (the scripts fail on one) |
| Archive behaviour | Archived guest link: 410; changes: 409 `EVENT_ARCHIVED`; organizer can still read and export |
| Original wedding platform | Legacy invitation and wedding dashboard load; legacy weddings never appear in the retention job |
| Production defaults | With `NODE_ENV=production`: deletion refused even with the flag on, jobs off, publishing off, marketplace off |

## 4. Bugs found and fixed in this milestone

| # | Bug | Fix |
| --- | --- | --- |
| 1 | A postponed event with no new date was featured as "Next up" with a countdown | Postponed (no date), cancelled, completed and archived events are never "upcoming" |
| 2 | Guests of a postponed event still saw the old date in large type | The card says "Postponed · New date to be announced" |
| 3 | The ended page said "This event has ended" twice | New copy: "Thank you for being part of it. Guest links for this event are now closed." |
| 4 | Public RSVP and invitation errors had no error code, so the page could not tell "ended" from "broken" | Public routes now return the code; the page shows "This event has ended" for 410 |
| 5 | Guest list reply filters pushed the page sideways on 320 and 375 px phones | Filters share one row and shrink on narrow phones |
| 6 | Admin Platform chips ("dry_run") overflowed their pill on phones and showed the raw value | Chips no longer shrink; values read "Dry run" |

Seen but not changed: in automated headless runs the "Weak connection" toast can appear when the busy QA machine is slow to answer (it fires after an 8-second request). It only fires for genuinely slow requests or a 2G connection, so it was left as designed.

## 5. Tests, lint and builds

| Suite | Result |
| --- | --- |
| Server unit and contract tests (jest, 28 suites) | **582/582 passed** (5 new lifecycle tests) |
| Database integration tests on a local replica set (8 files) | **95/95 passed**: admin 11, features 7, guests 5, lifecycle 8 (new), payments 20, vendor 9, WhatsApp 10, workspace 25 |
| Client tests (vitest, 23 files) | **302/302 passed** (4 new for Status & data). Run with `--testTimeout=20000`: with the QA site running on the same machine, three tests that pass alone hit the default 5-second timeout |
| Client lint (ESLint) | Clean |
| Client production build (Vite) | Passes |
| Server syntax check of every changed file | Passes (the server has no linter configured) |
| Responsive screens | 13 pages × 5 widths (320, 375, 390, 768, 1280) × light and dark = 130 checks. One real overflow (guest list reply filters at 320–375 px) and clipped status chips on the admin Platform page, both fixed and re-checked. Decorative invitation art that extends past the edge is clipped by its container and does not scroll the page |

## 6. Demo-ready versus production-ready

**Demo-ready now (local QA site):** every journey above, lifecycle and retention in dry-run, Super Admin and Support, WhatsApp simulator, test checkout, vendor marketplace, original wedding platform.

**Not production-ready until the blockers below are closed.** Production publishing and the marketplace stay switched off by flag; deletion cannot run in production by design.

## 7. Showcase script (about 12 minutes)

1. **Landing and sign-up (1 min).** Open `/`, then `/signup`. Create an organizer account.
2. **Create any event (1 min).** Choose "Community event", name it, finish setup (date, host, venue).
3. **Make the invitation (1 min).** Invitation builder: Summit template, plum, Editorial font, upload artwork. Toggle Desktop/Phone preview.
4. **Guests (1 min).** Import CSV (review screen, then report). Add one guest by hand.
5. **Pay and publish (1 min).** Plan page → Plus → local test checkout → Pay successfully. Invitation builder → Publish (confirm) → Save.
6. **Be the guest (2 min).** Open a guest link on a phone width. RSVP yes for two. Show the QR entry pass. Back as organizer: Attending filter.
7. **Pro WhatsApp (1.5 min).** Log in as `journey-qa@example.test`, Synthetic wedding → WhatsApp. Select guests, buy credits (test checkout), send, open Details to show delivered, failed and refunded.
8. **Lifecycle (1.5 min).** Log in as `lifecycle-qa@example.test`. Events list chips (Postponed, Cancelled, Completed, Archived). Open an archived event → Status & data: timeline, Download data, Restore. Open the postponed event's guest link to show the notice.
9. **Vendor (1 min).** Account menu → Vendor. Show the profile, listing (free 30 days) and an inquiry; then `/vendors` search as a visitor.
10. **Super Admin (1.5 min).** `vendor-admin-qa@example.test` → Overview, an event's Lifecycle and retention (Preview cleanup says dry run), Moderation, Payments, Audit, Platform → lifecycle preview for a date 100 days ahead.
11. **Support (30 s).** `support-qa@example.test`: same pages, no change buttons.

All QA passwords: `EventsLocalOnly123!` (synthetic local accounts only).

## 8. Launch blockers, ranked by severity

| Rank | Blocker | Why it blocks launch |
| --- | --- | --- |
| 1 | Production credential rotation | Earlier keys were exposed during development; nothing goes live on them |
| 2 | Production privacy and retention approval | Deletion stays dry-run until the policy (90/180 days, early deletion, legal holds on payments) is approved and the jobs are authorised |
| 3 | Genuine Paystack test-key checkout and webhook verification (event plans, WhatsApp packs, vendor listings) | Only the local test checkout has been exercised end to end |
| 4 | Real Meta template approval and a controlled live WhatsApp verification | Only the simulator has been used |
| 5 | Controlled Super Admin production-role migration | Roles must be granted to real staff accounts in production with the audit log on |
| 6 | GitHub CI, staging and deployment readiness | No CI run or staging deploy of this branch yet |
| 7 | External inquiry notifications and renewal reminders (email/SMS) | Vendors only get in-app alerts today |
| 8 | Vendor recurring subscriptions versus manual 30-day renewal | Manual renewal works; automatic billing is a commercial decision |
