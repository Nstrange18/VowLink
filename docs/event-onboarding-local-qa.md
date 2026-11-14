# Event onboarding — Phase 2 local QA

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
  (use Resume setup/Open event; IDs are assigned by the API). Completed setup
  links also resolve to the overview. Create an event opens the new-draft form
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
   Unsaved edits are not autosaved; leave only after the save confirmation.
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
  concurrency rejects stale saves. Ready events are summaries, not editable
  dashboards in this release. Completion does not publish anything.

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
