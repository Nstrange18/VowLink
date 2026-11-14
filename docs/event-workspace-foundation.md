# EventWorkspace foundation — current Phase 2 boundaries

Wedding and Birthday are the server-controlled launch types. A ceremony or
reception is an activity within an event, not another workspace type.

## Account identity and compatibility

User owns identity, display name, optional phone, login/reset credentials, and
all existing financial data. New identity-only accounts are explicitly marked
accountMode=events. Registration creates zero events. The existing wedding
signup endpoint/form remains a separate compatibility path requiring partner
names and atomically creating its legacy wedding snapshot/mapping.

User wedding fields remain authoritative for every existing wedding operation.
Both partner names may be omitted on identity-only records; legacy wedding saves
retain required-name validation. Snapshot content is private, can become stale,
and is never used for rendering or granting new workspace benefits. Mapping,
creation metadata and internal write revisions are hidden from normal queries.

## New event boundaries

EventWorkspace owns shared details and independently validated wedding/birthday
details. Draft creation requires type/title and explicit authenticated ownership.
Ready setup requires title, calendar date, timezone, appropriate names, and a
location or To be announced. Birthdays separate organizer and honoree; no honoree
account, age or birth date is required. Type/owner/authority are immutable.

New workspaces use dataSource=workspace and entitlementPolicy=none. Only the
compatibility wedding uses legacy_user/legacy_account and the default mapping.
A default pointer is never a general authorization grant. The legacy helper
fails closed for unmapped identity-only accounts rather than guessing a wedding.
Explicit event access always queries workspace ID plus authenticated owner.

## Authority, concurrency and financial preservation

No existing data authority is switched. No central writers, mirroring, backfills,
or migration are enabled. All existing tier, AI/WhatsApp balances, ledgers,
purchases, gifts and honeymoon amounts retain their current authority/behavior.
New events do not inherit paid access even when their account owns a paid wedding.

Creation uses a private owner-scoped UUID retry key, canonical payload fingerprint,
a unique index and an account write lock in a replica-set transaction. The draft
cap is configurable (default five); retries resolve before the cap check. Setup
uses validated document saves and optimistic revisions. Raw database/operator
writes bypass these contracts and are unsupported. No generic update API exists.

Only setup, resume and unpublished summaries are exposed for new events. There
are no full dashboards, vendor tools, paid operations, publication, activity
permissions or per-activity RSVP changes in this release. New event accounts
are blocked from legacy APIs; existing wedding clients keep their routes.

See [Phase 2 QA and API contracts](event-onboarding-local-qa.md) for exact URLs,
manual steps, retry/limit behavior and verification commands. Local QA and the
integration suite use fresh synthetic loopback replica sets, no production data
or external provider credentials. Nothing is migrated, committed or deployed.
