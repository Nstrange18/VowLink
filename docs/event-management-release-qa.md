# Wedding / Birthday event-management batch

Local synthetic QA only. No production database, provider credentials, payment,
messaging, migration, commit or deployment is part of this batch.

## Implemented boundary

- Account identity/session and all legacy purchases, credits and balances remain
  on User. The legacy wedding dashboard and `/invite/:slug`, RSVP and check-in
  paths retain their existing storage and behavior.
- Workspace-owned events resolve only through explicit ID + authenticated owner
  + `dataSource:workspace`. No default-wedding fallback. Incomplete events must
  finish setup before opening management tools.
- New guests use WorkspaceInvitation, built from the selected existing Invitation
  schema fields in a separate collection. No legacy check-in or messaging fields
  are copied. Slugs are random 24-byte capabilities. Revocation invalidates the
  link and excludes its response from counts while retaining its stored history.
- New RSVP rows carry workspaceId and a `workspace:<invitationId>` currentKey.
  Writes reuse the existing replica-set transaction utility/current-response
  ordering. Allowance, publication, revocation and deadlines are checked on the
  server; conflicting edits contend on the invitation. The response transaction
  also locks the workspace, so publication/deadline changes serialize correctly.
  New RSVP/guest edits reject standalone-database fallback. No messages are sent.
- EventWorkspace.shared.rsvpDeadline is the single RSVP deadline authority. The
  invitation editor changes it alongside design settings; the details form
  preserves an omitted deadline. Revision conflicts retain client edits.
- InvitationSettings owns only template, accent, message and publication state.
  Existing free Minimalist/Floral layouts, border/ornament utilities, RSVP form,
  validators and type-specific setup form are reused. Premium assets, WhatsApp,
  registry, seating, vendors and new-event check-in are not exposed as tools.
- Guest creation uses owner/workspace-scoped UUID retry keys plus a fingerprint
  and an actual compound unique index. Guest editing/removal requires a revision.
- Dashboard counts include active invitations, allowed seats, accepted/declined
  invitations, awaiting replies and confirmed attending people. Refresh responses
  rereads the server; returning focus to the dashboard also revalidates it.

## Commercial release gate

`EVENT_WORKSPACE_INVITATIONS_ENABLED` is **false unless explicitly `true`**. It
controls new-event publication and public reading/RSVP, not a purchased plan.
Owners can prepare their event, design and guests while it is closed. The local
QA harness alone explicitly enables it for synthetic journeys.

Before enabling it outside synthetic QA, approve publication eligibility and
event/guest limits, whether new-event invitations are free or chargeable, and any
new purchase-to-workspace mapping. No prices, balances, credit reservations,
automatic premium entitlement or legacy purchase transfer were introduced.

## Session / navigation

Ordinary sign-in lands on Your events. A narrow internal returnTo allowlist
preserves event and supported legacy-tool deep links; each destination then
authorizes its own explicit workspace. A foreign workspace never renders data.
Legacy weddings remain a separate Your events entry. Platform-admin navigation
is unchanged. Late registration/login/refresh and event responses cannot replace
another account's session or visible event state.
Private event responses use no-store and vary by Authorization. Page restore,
window focus and visibility changes recheck session identity even when a
suspended tab missed storage events from another sign-in.

An unmapped legacy wedding counts as an existing occasion: returning owners see
Your events and an Open wedding dashboard card, with new-event creation hidden
until requested. This does not create or backfill a workspace mapping.

Setup, invitation and guest edits retain Stay / Discard / Save-and-leave behavior;
save failure prevents leaving. Setup keeps draft wording; completed-event forms
use Save changes. No event type conversion is allowed.

The two React warnings were traced with an unsuppressed microtask stack. The
source was user-event's document capture handler synthesizing `change` on blur,
through RTL's synchronous eventWrapper, when UnsavedSetupDialog focused Stay in
a React passive effect. Tests using direct router.navigate skipped the blur a
real navigation click performs. Awaiting blur/change before that programmatic
transition fixes the harness without removing focus restoration or suppressing
warnings. All 35 navigation/isolation assertions then passed without warnings.

## Run locally

From server: `node scripts/event-local-qa.cjs --port-offset=110`.
This creates a fresh temporary loopback replica set and starts API 5167 and
frontend 5300. It never loads the production server or .env. External TCP/fetch
is rejected. Legacy public invitation/RSVP paths are enabled only with email
delivery stubbed; payment/messaging actions remain unavailable. The harness now
seeds a workspace owner, ready Wedding/Birthday and a legacy invitation for
repeatable review; it prints their fresh URLs on startup.
Temporary Mongo startup failures now report the local log path and bounded child
diagnostics. Data/IDs change after restart; no database files belong in Git.

- Signup: http://localhost:5300/signup
- Sign-in: http://localhost:5300/admin/login
- Your events: http://localhost:5300/events
- Synthetic legacy owner: `legacy-events-qa@example.test` / `EventsLocalOnly123!`
- Browser-created synthetic owner: `journey-qa@example.test` / `EventsLocalOnly123!`

Current-session example URLs (fresh harness run will use different IDs):

- Wedding: http://localhost:5300/events/6b01d55465a3c9d9c877a872
- Birthday: http://localhost:5300/events/6b01d55565a3c9d9c877a874
- Append `/setup`, `/guests`, `/invitation` to each event URL.
- Wedding guest: http://localhost:5300/event-invite/72abf8c6c9c59169378c8bfc3d49f854da52adcc830430e2
- Birthday guest: http://localhost:5300/event-invite/57f227292f25107763a8d3f7ad92ec1baff3ee6f11585dcc

The harness was restarted after final checks to load the final server source.
These review examples were recreated through the real local API, including both
RSVP submissions and dashboard count verification. Browser journeys/screenshots
were recorded before that restart; all records remain disposable synthetic data.

## Repeatable manual checks

1. Register identity, create Wedding, complete its setup with partner names.
   Customize Floral/message/color; publish and save. Add a guest with allowance 3.
   Open the unique invitation, submit Yes with count 2; overview must show 1
   invitation, 3 invited, 2 attending, 0 awaiting, 1 accepted, 0 declined.
2. Under the same account create Birthday, with honoree Robin and organizer Pat.
   Customize Minimalist and a different message; add one allowance-2 invitation.
   Submit Yes with count 1. Birthday overview must show 1/2/1/0/1/0 respectively;
   Wedding remains at 1/3/2/0/1/0. Refresh both tabs and reopen public links.
3. Edit a completed setup, Cancel, choose Stay/Discard/Save changes and leave.
   Make a stale edit in a second tab: 409 must keep edits and block leaving.
   Unpublish or remove the guest: its public link must stop accepting RSVP.
4. Sign out, visit an internal event URL, sign in; it must return to that event
   only after authorization. A different account's ID must show no event data.
5. Ordinary legacy login must land on Your events, then Existing wedding opens
   the unchanged legacy dashboard. New event records must not appear in its
   guest, RSVP, purchase or check-in data.
6. Keyboard: Tab through navigation, native selector, fields and modal choices;
   Escape selects Stay, focus returns, and pending saves cannot double-submit.
7. Check both themes and a real 375px viewport. Native refresh/tab-close should
   warn only with dirty/pending edits. Browser support must be verified honestly:
   the current IAB viewport override acknowledged 375px but DOM measurements
   remained 1280x720 even in a fresh tab. This is not a completed mobile check.
   The refresh attempt did not expose a native dialog through getJsDialog;
   native refresh/tab-close confirmation remains unverified.

## Evidence to retain

Real database suite covers both journeys, idempotency/concurrency, revision
conflicts, foreign/sibling guest denial, legacy isolation, deadline preservation,
closed publication, revocation and rate limits. It asserts zero external attempts.
Backend full regression and frontend full suite include existing FAQ, invitations,
RSVP, billing and messaging tests with provider mocks. Lint/build must pass on the
final diff. Existing circular vendor/react-vendor build warning and legacy
Mongoose `new` deprecation warnings are separate from the fixed React warnings.

Final automated results: full frontend 227/227 across 16 files (one isolated
fork, bounded heap, no React navigation warnings); full backend 436/436 across
19 suites; real synthetic replica-set integration 25/25, including deleted-owner
capability denial. External integration attempts: zero. A prior sandbox backend
run hit explicit loopback EACCES and passed on authorized retry. One later
frontend run failed before tests with `Fatal process out of memory: Zone`; only
about 380 MB of 8 GB RAM was free. Pausing this task's own QA processes and
running checks sequentially with a bounded single fork produced the clean run.

Browser evidence: both create → customize → add guest → invitation → RSVP →
dashboard journeys completed. Wedding counts were 1 invitation / 3 invited /
2 attending; Birthday independently showed 1 / 2 / 1. Sign-out and intended
Wedding deep-link sign-in worked. Legacy sign-in reached Your events and exposed
its wedding dashboard entry. Both desktop themes were inspected and captured.
The final legacy card and legacy dashboard browser recheck were interrupted by
repeated CDP/reconnection timeouts; automated legacy navigation/API regression
passed. Mobile sizing and native refresh/tab-close prompts remain unverified as
described above. No warning suppression or dependency changes were introduced.

Accumulated diff: account UI/session and workspace navigation isolation, completed
setup editing, the scoped management journey, tests, and local QA documentation.
No staged files, detected private-key/live-key/database-URL patterns, generated
database artifacts, pricing changes, payment changes, dependency changes or
unrelated feature files were included. Orphaned workspace data retention after
legacy account deletion remains a separate lifecycle decision; public access is
denied immediately when the owner no longer exists.

Final lint and production frontend build passed. The build retains the existing
vendor/react-vendor circular-chunk warning; no new React warnings remain.

## Focused release-readiness review (22–23 November 2026)

The preceding results describe the previous implementation batch. This section
records the follow-up readiness pass and supersedes its mobile verification gap.

### Feature parity (read-only inventory)

Available means implemented in this checkout, subject to existing plan gates.
Partially adapted means a smaller working subset, not full legacy parity.
All new-event public invitation/RSVP availability additionally requires the
default-closed release gate; preparing an event does not grant paid entitlement.

| Capability | Legacy wedding | New Wedding | New Birthday |
| --- | --- | --- | --- |
| Dashboard | Available: legacy reporting/actions | Partially adapted: six scoped invitation/attendance counts | Partially adapted: same scoped counts |
| Settings | Available: wedding details, design and content | Partially adapted: essentials, partner names, revision-safe editing | Partially adapted: essentials, separate honoree/organizer |
| Templates/customization | Available: existing catalog and plan-dependent controls | Partially adapted: Minimalist/Floral, accent and message | Partially adapted: same, event-appropriate wording |
| Invitations/guest import | Available: CRUD and plan-dependent bulk import | Partially adapted: manual CRUD, paginated list, private links; import pending | Partially adapted: same; import pending |
| RSVP | Available: hardened responses, deadlines, legacy reporting | Available core journey: allowance, Yes/No, deadline, updates and headcounts; detailed meal/contact/message reporting pending | Available core journey: same; detailed reporting pending |
| Check-in/staff | Available: existing Plus/Pro and staff permission gates | Pending | Pending |
| Seating | Available: existing Pro tool | Pending | Pending |
| WhatsApp/reminders | Available: existing tier/credit/provider gates | Pending; no sending tool exposed | Pending; no sending tool exposed |
| Schedule | Available: wedding timeline/ceremony/reception content | Pending | Pending |
| FAQ | Available: editor and published guest section | Pending | Pending |
| Gallery/music/wishes | Available: existing content and plan gates | Pending | Pending |
| Registry/gifts | Available: existing wedding registry/payment behavior | Pending | Pending |
| Vendors | Pending in this checkout; no mounted marketplace route/screen | Pending | Pending |

Event type is Wedding/Birthday. Ceremonies, receptions and future sessions remain
activities within an event; this release introduces no activity/guest-access model.
No vendor branch was switched to, merged or represented as a shipped capability.

### Publication, limits and financial audit

Legacy server enforcement remains account-owned: unpaid cannot publish/use live
invites or RSVP; Classic (`free`) allows one invitation link and 20 distinct
invitation responses; Plus 100/100; Pro 500/500. Existing RSVP edits remain
possible at the response limit. Check-in is Plus/Pro, advanced staff/seating Pro;
bulk import Plus/Pro. Existing checkout verification checks payment success,
mode, account/customer identity, payment type, tier, amount and currency. The
development upgrade bypass remains disabled in production. No payment code,
balance, credit or purchase mapping was changed by this readiness pass.

New workspaces always have `entitlementPolicy:none`. The invitation service does
not read User.tier/credits to authorize a new event. Publication requires a ready,
owned event plus `EVENT_WORKSPACE_INVITATIONS_ENABLED=true`; public reading/RSVP
also checks live owner existence, publication, revocation and deadline. The flag
is an operational release gate, not a payment or per-event entitlement check.
There is no published-event, total-event, total-guest or total-RSVP commercial cap
for either new type. The only account limit is five unfinished drafts by default
(`MAX_UNFINISHED_EVENT_DRAFTS`, validated 1–100, transactionally enforced). A 1–10
per-invitation allowance and 25-row guest pages are validation/pagination rules,
not a commercial plan. Completing drafts frees draft slots.

Decisions required before enabling production publication, separately confirmed
for Wedding and Birthday:

1. Is the implemented basic invitation/RSVP journey free to every eligible owner,
   a limited trial, or chargeable? Until approved, keep the flag closed. If
   chargeable, an explicit workspace entitlement and verified purchase mapping
   must exist before enabling it; the current flag alone is insufficient.
2. Specify numeric active/completed event, invitation/guest and response limits,
   or explicitly approve no commercial cap, including enforcement behavior for
   edits, revoked links and over-limit accounts. Retain the approved five-draft
   limit unless product changes it. A global flag currently enables both types;
   a type-restricted release would need explicit server policy first.
3. Confirm eligible accounts/rollout audience, publication duration and what
   expiration/unpublishing does to existing links and response updates. Current
   unpublishing/revocation immediately denies public access.
4. Confirm legacy purchases remain on the original wedding and new events receive
   no premium templates, messaging credits, check-in or registry benefits. Any
   future transfer/refund/upgrade rule needs a separate approved implementation.
5. Approve the intentionally smaller parity scope above and Birthday's lack of
   registry, check-in, import and messaging tools before marketing either release.

These decisions are production blockers for enabling public new-event publishing;
no new prices or commercial rules have been implemented.

### Privacy changes

The legacy public invitation previously serialized the complete Invitation and
included account email plus RSVP phone/email. It now allowlists rendering fields,
removes contact details and provider/check-in history, sets no-store and returns
generic server errors. Its RSVP acknowledgement now returns attendance/name/count
only, without persistence IDs or contacts. The guest re-enters contact information
when updating an RSVP; stored owner-side contact records are preserved.

The legacy invitation ID remains required by the original RSVP contract, owner
ID by existing guest registry/local music behavior, and checkInToken by the entry
QR. That token is an intentional guest entry capability, not a session JWT or
staff grant; existing PIN/owner authorization remains enforced. Removing it would
break accepted check-in behavior. Published registry bank details are intentional
guest-facing gift instructions, not account login credentials. New workspace
public payloads contain no owner/guest IDs, contact fields, retry keys, session
tokens or balances; post-RSVP exact-shape/privacy assertions cover both types.

Disabled registry fields are omitted from the public invitation even when gift
instructions remain saved on the owner. Enabling the existing registry still
publishes its configured instructions; payment routes/behavior are unchanged.
The public wishes endpoint also returns generic failures with no-store headers.

### Current QA fixtures

Start `node scripts/event-local-qa.cjs --port-offset=110` from server. The seeded
synthetic owner is `journey-qa@example.test` / `EventsLocalOnly123!`; legacy owner
is `legacy-events-qa@example.test` with the same synthetic password.

This run's ready events:

- Wedding: http://localhost:5300/events/6b043990a9a5ff0a2fb29621
- Birthday: http://localhost:5300/events/6b043990a9a5ff0a2fb29623
- Append `/setup`, `/guests`, `/invitation` for each editor/list.
- Wedding public: http://localhost:5300/event-invite/21b5725429536aaf744a9937cb9f86fc9550c8a6e96c17f0
- Birthday public: http://localhost:5300/event-invite/a841df27ad8c8edb4979d278853030461a60f9fbfc46840f
- Legacy public: http://localhost:5300/invite/synthetic-legacy-qa
- Legacy dashboard: http://localhost:5300/admin/dashboard (sign in as legacy owner).

The harness was refreshed to load final backend source after the mobile/native
journeys. The current links above are fresh fixtures with no workspace RSVP yet;
earlier screenshots/count evidence belongs to the previous disposable fixture IDs.
The legacy browser journey was repeated against this refreshed backend.

At 375×812, inspect each route in both themes. Long guest names wrap; controls
stay inside the viewport. Publication checkbox dimensions are explicitly 20px,
fixing the inherited full-size input styling found in browser QA. Open RSVP,
enter synthetic phone `07000000001`, choose count 2 and submit; only that event's
dashboard should change. Edit setup then exercise Stay/Discard/Save-and-leave.
For native warnings, click a field first (browser user activation), change a
value, press refresh, cancel and confirm separately, and repeat with tab close.
Clean/saved forms should leave without warning. Do not disable real warnings.

### Readiness evidence and remaining scope

- Twenty real 375×812 screen/theme combinations were captured: Wedding/Birthday
  dashboard, setup, guests, invitation editor and public invitation, light/dark.
  Every measured document width was at most 375px. Screenshots were inspected.
  Existing slow-network banners were left functional; they can be dismissed via
  their existing control and were not suppressed for QA.
- Fixed the oversized publication checkbox and centered the embedded RSVP modal.
  Removed its nested scroll container. The submit button is reachable by scrolling
  the single dialog. Wedding RSVP saved 2 people; Birthday independently saved 1.
- A separate task-owned headless Chrome session established real user activation,
  observed four native `beforeunload` dialogs and explicitly canceled/confirmed
  refresh and tab close. Cancellation retained URL and edits; confirmed refresh
  restored saved values and confirmed close destroyed the target. No handler was
  disabled or replaced. This supersedes the earlier unverified native-warning gap.
- Real legacy sign-in → Your events → original dashboard and original
  `/invite/synthetic-legacy-qa` → `/api/rsvps` → `/rsvp-response` passed in Chrome.
  Email was stubbed and external browser/server requests blocked. No production
  data, messages or payments were involved.
- Focused frontend regressions: 103/103, including all 24 navigation tests and
  legacy invitation sections/RSVP. No blocked-navigation React warnings. Focused
  backend: 50 RSVP checks plus final 32 FAQ/public privacy checks, all passed.
  Real synthetic replica integration: 25/25, zero external attempts. The complete
  227 frontend / 436 backend runs above are prior-batch results, not repeated full
  runs for these scoped changes. Lint, frontend build and backend syntax passed;
  existing circular-chunk/Mongoose deprecation warnings remain.
- Reviewed accumulated scope now contains 48 files: the previous 44 plus the two
  legacy public routes and their two existing test files. No staged files,
  dependency/payment changes, migrations, synthetic database files or detected
  private-key/live-key/remote-database patterns. Browser scripts/screenshots and
  temporary database directories live outside the repository. No commit/push.
- Cross-browser/device coverage remains limited to desktop Chromium emulating
  375px; iOS Safari, Android keyboards and OS/browser-specific close behavior were
  not tested. Native unload warnings are browser-controlled and are not promised
  on mobile process termination. These are coverage limitations, not suppressed
  warnings or known application failures.
- Production publication remains blocked on the explicit eligibility/limits/
  entitlement decisions above. Extra dashboard tools remain pending as shown in
  the parity matrix; none was represented as a working placeholder.

The first CLI browser repeatedly timed out; its documented diagnostic ran and
native-dialog auto-accept was disabled. A temporary automatic-review usage failure
also prevented one browser retry. The review service recovered, and the separate
Chrome checks completed the affected work. No failed check was called a pass.
