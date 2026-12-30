# Event onboarding — Phase 2 local QA

Current event-management scope and verification are documented in
[event-management-release-qa.md](event-management-release-qa.md). Earlier Phase 3
warning notes below are historical: the synthetic blur/change test-wrapper issue
has since been traced and fixed without suppressing React warnings.

From `server/`, run `node scripts/event-local-qa.cjs`. An installed/cached mongod
is required; pass its path as an argument if needed. No dependencies are installed.
This uses a fresh temporary synthetic replica set on 27029, API on 5057 and Vite
on 5190. Occupied ports fail startup rather than reuse another service. It strips
inherited secrets, never loads .env/server.js, blocks external backend connections,
and does not start messaging, payments, vendor APIs or scheduled jobs. Ctrl+C
stops all QA processes. Each restart creates new data; temporary database files
remain outside the repository. `--check` verifies startup on free ports and exits.
Use `--port-offset=20` to run a separate fresh instance without stopping another
QA session: MongoDB 27049, API 5077, frontend 5210. Offsets 0–1000 are accepted;
occupied ports still fail closed. Substitute 5210 for 5190 in the URLs below.

## Exact URLs

- New account: http://localhost:5190/signup
- Sign in: http://localhost:5190/admin/login
- Event home (saved events first for returning accounts): http://localhost:5190/events
- Draft setup: http://localhost:5190/events/ACTUAL_EVENT_ID/setup
- Completed event overview: http://localhost:5190/events/ACTUAL_EVENT_ID
  (use Resume setup/Open event; IDs are assigned by the API). Completed overviews
  offer Edit event details at the same /setup route. Create an event opens the new-draft form
  on an account that already has events; it is not the returning-user default.
- Preserved wedding signup form: http://localhost:5190/signup/wedding
- API: http://127.0.0.1:5057/api

The seeded legacy login is `legacy-events-qa@example.test` /
`EventsLocalOnly123!`. It retains a legacy Pro tier for compatibility checks.
The launcher exposes accounts/events APIs and login/signup/refresh/profile reads.
To verify legacy dashboard access, it also permits real authenticated GETs for
invitations, RSVPs, registry gifts and reminder history. All other legacy routes,
including payment and messaging actions, are unavailable. The legacy fixture has
no workspace mapping. The integration suite separately verifies existing settings,
invitation creation, public invitation URLs and RSVP persistence.

## Manual flow

1. Register with display name/email/password, optional phone. No partner fields
   appear. Repeating the email must fail without creating another account/event.
2. Choose Birthday and enter a title. Create draft; save a honoree and organizer
   with different names. Leave date/location blank and Save draft.
3. Return to /events, refresh, sign out/in, and resume. Saved values must return.
   Unsaved edits are not autosaved. Navigation offers Stay, Discard changes, or
   Save draft and leave; only a successful save permits the last choice to leave.
4. Complete with missing fields: expect accessible errors and focus on the first
   invalid input. Enter date/timezone and either a location or To be announced.
5. Complete setup. Expect a dedicated unpublished event overview, no wedding
   dashboard, paid tool links, booking or publication claims. Refresh to verify
   persistence. Sign out/in: the event home must show Open event, without asking
   you to repeat onboarding. Open event must return to the completed overview.
6. Create Wedding under the same account. Expect two partner fields and no
   birthday requirements. Repeat completion with a confirmed location.
7. Create five unfinished drafts. A sixth must be blocked. Completing one frees
   a slot; completed events are not counted toward the draft cap.
8. To test interrupted creation, delay/lose the POST response using browser
   network tools, then retry or refresh the selection page. The same owner/key
   must return the same event. Do not change the locked payload during recovery.
9. Open the same draft in two tabs. Save one, then the stale tab: expect a
   conflict and a reload option, without silently overwriting the newer version.
10. Sign in as a second account and try the first account's setup URL: no access.
    A new account visiting /admin/dashboard must return to /events. Legacy
    accounts still log into their existing dashboard.
11. Check light/dark themes and a 375px viewport: labels, errors, type selection,
    buttons and summary must remain readable with no horizontal overflow.

## API and operational contracts

### Phase 3 milestone 1 isolation checks

Current event URLs and legacy wedding authority remain unchanged. The shared
event boundary isolates list/setup/overview state by authenticated session and
explicit workspace ID. The server still authorizes every workspace request.
There is no shared event-data cache. Milestone 2 adds an owned-event selector
and a shared navigation guard for dirty or pending setup forms.

1. Create Wedding A1 and Birthday A2 under one account, and B1 under another.
   Open their current setup URLs in separate tabs. Save different names/locations.
2. Throttle requests in browser developer tools. Navigate A1 → A2 → A1 before
   earlier loads finish. Only the final visit's data may appear; errors, location
   selections and unsaved inputs must reset between workspaces.
3. Start an A1 save, then try to leave for A2 while the response is delayed.
   Discard is disabled while pending. Save draft and leave reuses that request;
   it leaves only on success. Stay cancels the leave intent without cancelling
   the save. A session change or forced unmount must invalidate late responses.
4. While a load/save is delayed, sign out in another tab, or sign in there as
   the other account. The old details must disappear. Late responses must not
   restore them. A1's account must receive no B1 details from B1's URL.
5. Check ordinary token refresh with unchanged identity: unsaved inputs remain.
   Recheck the legacy wedding login/dashboard and its existing invitation URL.

Automated delayed-response coverage is in WorkspaceIsolation.test.jsx and
api.session.test.js. Cross-account API enforcement is also covered by the real
synthetic replica-set integration suite. Intended-URL restoration remains later
work; current URLs and legacy login behavior are preserved.

### Phase 3 milestone 2 navigation checks

1. Open Switch event with Enter/Space, Tab to the labelled native selector, and
   choose another owned draft or overview. Escape closes it and restores focus.
   Legacy accounts also have a separate Existing wedding dashboard choice.
2. Change setup details, then use the selector, All your events, Sign out, or
   browser Back. Stay/Escape must retain inputs and return focus. Discard changes
   must navigate without a save. Save draft and leave must save the origin event
   before navigating. Sign out must retain the session until navigation is approved.
3. Repeat with a delayed save: repeated clicks must submit once, edits are disabled
   while saving, and Stay must cancel pending navigation. A failure must keep the
   form and restore field/error focus. Retrying must use the current revision.
4. In two tabs, save tab A and make a stale change in B. Save draft and leave in B
   must report the conflict and retain edits. Reload saved setup must also ask
   before discarding them. Test an invalid timezone and an offline save similarly.
5. Refresh/close a dirty or pending form after interacting with it: the browser's
   standard warning applies where supported. Browsers control its wording and
   may omit it on mobile/process termination; it does not save a draft. A clean
   form must not warn. Check 375px mobile and laptop in light and dark themes,
   including keyboard focus containment and return from the native modal.

Automated choices, Back, validation/conflict/network failures, pending save reuse,
session changes and unload registration are covered in EventNavigation.test.jsx.

### Completed-event editing follow-up

1. Complete one Wedding and one Birthday under the same account. Open each
   overview and choose Edit event details. Saved values must populate the matching
   type-specific form. Event type cannot be changed. Completed events use Save
   changes, and the leave dialog uses Save changes and leave.
2. Change a name/date/location, save, then refresh and return through the overview.
   Updated values must persist and setup must remain completed. Cancel and browser
   Back must protect edits with Stay/Discard/Save changes and leave; discarding
   must reload the saved overview without stale dirty state or a write.
3. Clear a required completed detail and try Save changes or save-and-leave:
   expect an error and retained editable values. Test invalid timezone, network
   failure, a pending save, and a stale revision from a second tab similarly.
   A failed save must not navigate or downgrade the saved event to a draft.
4. Switch between completed Wedding/Birthday events with unsaved edits. Failed
   saves retain the original form; successful save-and-leave opens the intended
   event. Separate names, validation, feedback and revision state must remain
   isolated, including after refresh and account changes.

The real synthetic replica integration suite verifies both completed types,
persisted revisions, rejected incomplete edits (even with complete:false), type
conversion rejection, foreign-owner denial, concurrent saves and unchanged event
entitlement policy. The follow-up run passed 19 integration tests and 49 relevant
backend unit tests. No configured external database or provider was used.

React-warning investigation: both original async-act warnings were reproducible
in focused tests around blocked navigation. Temporary step tracing placed the
warning inside the navigation transition. Awaiting render, typing and click
scopes did not remove it and introduced additional act-environment warnings, so
those experimental wrappers were removed. No warning filter, transition bypass
or disabled assertion was added. The exact remaining cause is unresolved.

Native warning check: Chrome reported an open JavaScript beforeunload dialog on
refresh after editing a completed Wedding, with automatic dialog acceptance
disabled. The automation connection timed out after dismissal; actual tab-close
warning and that dismissal's retained form could not yet be verified.

Verification record — 2026-11-21: final full frontend run passed 211 tests across
15 files with no failed tests or worker errors, retaining per-file isolation and
all assertions. The focused onboarding/navigation/isolation run passed 44 tests.
Earlier restricted-runner attempts had worker startup timeouts (including a
forked-worker retry); rerunning outside that restriction completed successfully.
This establishes a successful run, without claiming the precise cause of the
earlier startup failures. The two original React async-act warnings remain.
Frontend lint and production build passed; the existing circular vendor chunk
warning remains. Backend verification passed 49 relevant unit tests and all 19
synthetic replica-set integration tests. Browser checks confirmed the new editing
entry point, saved Wedding edits, Birthday validation and save/refresh persistence,
and completed-event Cancel opening the correctly worded leave dialog. Native
tab-close and native refresh-dismissal retention remain unverified as noted above.
No dependencies, billing changes, migrations, commits, pushes, merges or deployments.

Verification — 2026-11-16: full frontend 204 tests / 15 files passed with no
failures or worker errors. Lint and build passed (existing circular vendor chunk
warning; two React async-act warnings in navigation/isolation tests remain).
Synthetic offset-80 browser QA used localhost:5270 with fresh loopback data:
native Enter/Space/Tab selector access, Escape/Stay focus return, browser Back,
successful save-and-leave, explicit discard, real two-tab revision conflict,
pending-save reuse (one PUT), and retained Wedding/Birthday values passed.
375px mobile and 1366px laptop were checked in both themes with no overflow.
The browser connection timed out during the native refresh check; actual browser
prompt display/tab-close behavior remains unverified. Automated dirty/pending/
clean beforeunload registration passed. No backend code or contracts changed.

- POST /api/accounts/register: displayName/email/password/optional phone only;
  normalized unique email, hashed password, identity-only session, zero events.
- POST /api/auth/signup: preserved wedding compatibility contract.
- GET /api/accounts/session: explicit account profile, no financial or secret data.
- GET /api/events: owned new events, server catalog and draft cap; legacy wedding
  snapshots are not exposed as editable new events.
- POST /api/events: type and shared.title, Idempotency-Key UUID v4 header. The
  owner comes from verified authentication. The unique owner/key index and an
  account write lock inside a transaction enforce retries and the draft cap.
  Same key/different payload is 409; normalized payload ordering is canonical.
- PUT /api/events/:id/setup: shared/matching typed details, complete boolean and
  revision integer. Save draft accepts incomplete details; complete requires
  title, calendar date, IANA timezone, names and location state. Optimistic
  concurrency rejects stale saves. Completed event details can be edited through
  the same endpoint: full completion validation always applies and setupState
  stays ready even if a client submits complete:false. Type conversion remains
  forbidden. This does not enable dashboards or publish the event.

MAX_UNFINISHED_EVENT_DRAFTS defaults to 5; supported configured values are integers
1–100. Invalid configuration fails creation closed. Replica-set transactions are
required for draft creation. Retry keys and fingerprints are private and durable;
there is no key expiration/reuse window. Financial values remain account-owned.
New events always have entitlementPolicy=none, including for legacy paid owners.
New event accounts are server-blocked from legacy tools; mode is reloaded from
the database rather than trusted from JWT or browser storage.

Run backend tests, the opt-in integration/workspace-replica.test.cjs suite,
frontend tests, frontend lint and build. Integration tests use fresh loopback data
and block external providers. No configured production database is used.

For a lower-concurrency full frontend run, use `CI=true` and
`node node_modules/vitest/vitest.mjs run --maxWorkers=1 --pool=threads --testTimeout=30000 --hookTimeout=30000`
from `client/`. Keep per-file isolation enabled: `--no-isolate` leaks this suite's
file-specific API mocks across files and is not a valid verification workaround.

## Verification record — 2026-11-13

- Full frontend: 163 tests / 11 files passed in 103.08 seconds, with one thread
  worker, normal per-file isolation and no worker errors. Backend: 436 tests /
  19 suites passed. Real synthetic replica-set integration: 17 tests passed.
- Frontend lint/build passed; the existing circular vendor/react-vendor chunk
  warning remains. No dependencies or chunk configuration were changed.
- Real-browser QA on the fresh offset-20 instance passed identity registration,
  Wedding creation, incomplete save/reload/resume, validation focus, completion,
  persisted overview and returning sign-in. The unmapped seeded legacy account
  logged in and rendered its real dashboard without an onboarding redirect.
- Wedding and Birthday under one account retained different names, dates and
  timezones across reloads and two tabs. A stale Wedding save was rejected and
  did not overwrite saved values. Both completed to separate overview URLs.
- Wedding setup/validation and overview were checked in both themes; the
  overview also passed a 375px width check without horizontal overflow.
- The invitation test now waits for the envelope's absent state, handling the
  case where removal completes before a removal-watcher starts. Assertions and
  application transitions are unchanged.
- A minimal Node worker and a no-app JSDOM test passed; JSDOM initialization took
  34.50 seconds. One machine sample showed 100% CPU, 665 MB available memory and
  2,189 paging reads/sec. Resource contention contributed to startup risk, but
  timeouts and startup failures were never accepted as passing verification.

Reviewed scope: 39 files for account/workspace foundation, onboarding UI,
compatibility guards, tests, isolated QA helpers and documentation. No credentials,
database files, generated builds, dependency changes, backfills, billing changes
or unrelated features were found in that scope. Browser captures and diagnostic
logs remain outside the repository. Nothing was staged, committed, pushed,
merged or deployed by this verification.

## Persistent local showcase data (20 Dec 2026)

`node scripts/event-local-qa.cjs --port-offset=110` now keeps its data between restarts.
Everything lives in one folder outside the repository, `~/.vowlink-qa/<api port>/`:

- `db/` the MongoDB data files (the same replica set every time),
- `media/` uploaded photos, music and invitation artwork,
- `keys.json` the sign-in signing keys, so sessions stay valid after a restart,
- `backups/<time>-<label>/` a database copy (`db.json`) together with its `media/` and a
  `manifest.json`. One is taken on every start, every clean stop and every 30 minutes; the
  newest 15 are kept.

Synthetic sample data is seeded only into an empty database. Automated tests and
`--check` never touch this folder: they start their own temporary databases.
`--ephemeral` runs a throwaway copy the old way.

- Stop cleanly (takes a backup): Ctrl+C, or `npm run qa:data -- stop --port-offset=110`.
- Back up now: `npm run qa:data -- backup --port-offset=110`; list: `... list ...`.
- Restore: `npm run qa:data -- restore <backup folder> --confirm --port-offset=110`
  (backs up the current state first, then brings back the database and any missing media).
- One-time import into an empty data folder: `--import=<backup folder or db.json>` and
  `--import-media=<folder>`. Neither ever overwrites existing data or files.

A killed run recovers on the next start: a leftover database process is shut down
cleanly and MongoDB replays its journal. `npm run clean:local` protects the whole
`~/.vowlink-qa` folder.
