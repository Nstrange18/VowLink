# Milestone 5: VowLink Super Admin

Branch: `codex/event-workspace-foundation`. Local commits only. Nothing was pushed, merged or deployed. No production data, credentials, payments or settings were touched.

## 1. What was recovered

| Source | What it had | What happened to it |
| --- | --- | --- |
| Original wedding admin (`/super-admin/dashboard`) | Couples list, account-wide wedding plan changes, account delete, event payment refund reviews | Kept working at the same address. Every action now needs a server permission, plan changes and payment reviews are audited, and delete needs the account's email typed in. |
| Analytics routes (`/api/analytics`) | Admin-only usage numbers | Kept, now behind the `overview.read` permission. |
| Milestone 4 vendor review (`/vendor-review`) | Vendor queue, checks, decisions, reports | Kept, and the same decisions are now inside the console with audit and notifications. |
| `codex-vendor-marketplace` branch and `stash@{0}` | A separate vendor login, a featured flag and venue pages | Left untouched. Its separate authentication was not brought in. Featured listings and venues were not merged (see blockers). |
| Hardcoded Super Admin email check | One owner email granted everything | Retired. Access now comes from a stored role (see section 4). |

## 2. Old and new capabilities

| Area | Before | Now |
| --- | --- | --- |
| Access | One hardcoded email; `make-admin-dev` endpoint | Stored roles (Super Admin, Moderator, Finance, Support) with 15 permissions, checked by the server on every request against the database. `make-admin-dev` returns 410. |
| Overview | None | Real counts from the connected database, labelled with the database and environment. Ranges of 7, 30 and 90 days, 12 months and all time. Charts for sign-ups, events by type and revenue by product. Every tile links to the filtered list. A "needs attention" panel. |
| Users and organizers | Couples list only | Search and filters (organizers, vendors, original weddings, staff, suspended). Detail shows owned events, vendor profile, payments, WhatsApp credit balance, reports and admin history. Suspend and reactivate with a reason. Role changes for staff accounts. Wedding plan changes. |
| Events | None | Every event type with lifecycle (draft, ready, published, completed, original wedding), plan, payments, reports. Restrict and lift. Guest data is shown as counts only. Retention note. |
| Vendors | Separate review page | In the console: queue tabs, search, verification checks, approve, request changes, decline, suspend, reinstate, hide while reviewing, release hold. Listing eligibility (trial slot, paid-through date, slots left) is a separate panel from verification. Notes and history. |
| Moderation | Vendor reports with an automatic hold on two serious reports | One case per reported vendor, event or account. Categories, severity, status, assignment, notes, decisions with an effect, reopen and reverse. Complaints received by phone or email can be logged. Safer automatic hold rule (section 5). |
| Payments | Event refund reviews | One read-only ledger of event plans, WhatsApp packs and vendor listings, with filters. A "needs attention" view (duplicates, failed, paid but not applied, vendor trials and expiring listings). Payment detail with the existing refund review workflow, now audited. Nothing on the page calls Paystack. |
| Notifications | None | In-app inbox at `/notifications` with switches for each kind. Vendors get inquiry alerts and listing reminders (5 days before, 1 day before and on expiry). Admins get alerts for vendors waiting and serious reports. Email is logged locally only and never sent. |
| Platform | None | Read-only: feature flags, which providers are configured (true or false only, Paystack test or live mode from the key prefix), templates, media storage, notification health. No settings can be changed and no secrets are shown. |
| Audit | None | Append-only audit log of every admin change, with actor, reason, before and after. Shown in the console and on each user, vendor, event and case. |

## 3. Commercial gap: recurring subscriptions

Vendor listings are still a manual ₦3,000 payment for each 30-day period. There is no automatic recurring billing. The console and this document describe it as manual renewal. Real recurring subscriptions remain an unresolved launch requirement.

## 4. Roles and the migration path

Roles live on the account (`adminRoles`) and only apply to accounts with `role: "admin"`. Customer accounts never gain staff powers, and a suspended account loses access.

| Role | Can |
| --- | --- |
| Super Admin | Everything, including role changes and the original wedding tools |
| Moderator | Overview, users, events and vendors (read), vendor review, event restriction, moderation, audit |
| Finance | Overview, users, events and vendors (read), payments and refund reviews, audit |
| Support | Read the overview, users, events, vendors and payments; no changes |

The last Super Admin cannot be removed, and you cannot remove your own Super Admin role.

**Before deploying**, the owner account needs its role, or nobody will be able to open the console:

```
node scripts/grant-admin-role.cjs --email <owner email> --role super_admin           # dry run, shows what would change
node scripts/grant-admin-role.cjs --email <owner email> --role super_admin --confirm # applies it and writes an audit entry
```

The script refuses accounts that own events or a vendor profile, so staff accounts stay separate from customer accounts. `--remove` takes a role away.

## 5. Automatic hold rule

The Milestone 4 rule hid a listing after two serious reports. That could be abused by one person with two accounts, or by anonymous reports.

A target is now hidden automatically only when all of these hold:
- two or more different reporters filed serious reports, counted by account or network fingerprint, from at least two different networks;
- at least one reporter is signed in with an account older than 7 days;
- no admin cleared a hold on the same target in the last 30 days.

Otherwise the case goes to high severity and admins are alerted, and the listing stays visible until someone decides. Every decision can be reversed by reopening the case with a different effect. Reporters' network details are stored as a hash and never shown.

## 6. Tests

- Server unit tests: 27 suites, 577 tests pass (the three slowest suites time out when run alongside the client suite and pass when run on their own).
- Database integration tests (replica set): 87 of 87 pass across 7 files, including 11 new Super Admin tests covering permissions, cross-account access, suspension, moderation and the hold rule, audit, payments and notifications.
- Client tests: 22 files, 298 tests pass, including 5 new console tests. The plan page test is timing-sensitive when the whole suite runs under load and passes on its own.
- ESLint is clean on all new and changed client files. The client production build passes.

## 7. Browser scenarios (local app, synthetic data)

All run on the local QA app at port 5300 with synthetic accounts.

- **A. Metrics and drill-down.** The overview loads real counts from `vowlink_events_qa` (development), labelled as such. I searched for an organizer, opened their account (events, payments, WhatsApp balance) and then their conference event. The event page shows guest counts only, not names or contacts.
- **B. Vendor approval.** "Synthetic Sound & Lights" went from waiting to approved. Every verification check was ticked (Verified badge) and a free trial slot was offered (slot 2 of 50). The listing stayed "trial available" until the vendor accepts, so verification and paid listing stay separate. Four audit entries were written.
- **C. Reports.** Ada's Kitchen (two anonymous serious reports) stayed visible, because anonymous reports alone no longer trigger the automatic hold. I assigned the case, started review and resolved it with "hide listing", then reopened it with "make visible again". The spam event case was resolved with "restrict event", and its public pages went off. Every step appears in the case history and the audit log.
- **D. Payments.** The ledger shows event plans, WhatsApp packs and vendor listings together. "Needs attention" lists the duplicate upgrade, the failed pack, paid-but-not-applied payments, active vendor trials and listings close to expiring. The duplicate payment's detail page shows the refund review steps, and nothing calls Paystack.
- **E. Blocked access.** A customer account gets 403 on every admin endpoint and an "Admins only" page. The Support role can read the overview and payments, but gets 403 on moderation, audit, platform and suspending an account. Signed-out visitors get 401 and go to sign-in.
- **F. Original wedding admin.** `/super-admin/dashboard` still loads for the Super Admin.

**Screens.** Overview, users, moderation, payments, vendors and notifications were checked at 375, 768 and 1280 px in light and dark: 30 screens with no sideways page scrolling. On phones, wide tables scroll inside their card.

## 8. Release blockers and known limits

1. Run `grant-admin-role.cjs` for the owner in production before deploying, or the console is locked for everyone.
2. Recurring vendor subscriptions are not built; renewal is manual.
3. Email and WhatsApp delivery of notifications is not built. Only in-app notifications work.
4. Listing reminders run when an admin presses the button. There is no scheduled job.
5. Events have no archive state. Nothing is deleted or archived automatically.
6. Featured listings and venue pages from the old vendor branch were not merged.
7. A suspended user keeps their current access token for up to 1 hour. Refresh and new sign-ins are blocked straight away.
8. The vendor list in the console shows at most 100 vendors per tab.
9. Production public-event publishing stays off behind the existing feature flag.
