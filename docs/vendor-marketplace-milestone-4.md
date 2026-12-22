# Milestone 4: Vendor Marketplace

Branch: `codex/event-workspace-foundation`. Local commits only. Nothing was pushed, merged or deployed.

## 1. The recovered branch and stash

`codex-vendor-marketplace` and `stash@{0}` are still there, unchanged. Nothing was merged from them.

The old work used its own vendor login (`Vendor.ownerPassword` plus separate vendor tokens). The blueprint asks for one account that can be both organizer and vendor, so its models, routes and screens could not be reused as they were.

Reused, after adapting:
- the category list and default services, reworded so they fit any event and not only weddings;
- the shape of the profile fields (business details, contacts, socials, packages);
- the idea of a verification checklist for each category.

Written new:
- the account model and authentication (it now uses the normal VowLink token);
- the listing and billing rules;
- moderation;
- every screen, built on the Atelier design.

## 2. What was built

**One account, two workspaces.**
- The account menu and the mobile drawer show Organizer · Your events, Vendor · Your business, and Find vendors.
- Switching is a link. There is no second login, password or token type.
- Outside event pages, the header shows the workspace label (Vendor workspace, Vendor review or Find vendors) where the event switcher normally sits.

**Vendor workspace (`/vendor`).**
- *Overview* shows a checklist, the next step, stats and recent activity.
- *Business profile*:
  - name, tagline and description;
  - up to 3 categories;
  - services, cities and service areas, starting price;
  - phone, WhatsApp, email, website and socials;
  - packages;
  - a private note to the reviewer.
- Drafts save with a revision check, a save bar and an unsaved-changes guard.
- *Portfolio*: logo, cover and up to 12 photos. Images use the existing `mediaStorage`, and replaced images are deleted.
- *Listing and billing*:
  - free trial;
  - ₦3,000 Paystack test checkout;
  - pause and resume;
  - payment history.
- *Inquiries*: Open, New and Archived filters, mark as read, archive, and reply by email, phone or WhatsApp.
- Submitting checks that the profile is complete: a description of at least 60 characters, a category and services, a city, one contact and 3 photos.
- If an approved vendor renames the business or changes categories, the profile goes back for review.

**Public marketplace (`/vendors`, `/vendors/:slug`).** Free, and works signed out.
- Search, plus filters for category, city, sort, verified only and maximum price, with pagination.
- The vendor page has about, services, portfolio, packages, contact links and an inquiry form. The form has a honeypot, allows 3 per day per IP, and blocks messages to your own listing.
- A report sheet: the same reporter cannot report again within 24 hours. Two serious reports from different people put a moderation hold on the listing.

**Vendor review (`/vendor-review`, Super Admins only).**
- Status tabs and a Reports tab.
- A details sheet with the verification checklist. When every check is ticked, the vendor gets the Verified badge.
- Decisions: approve, request changes, decline, suspend, reinstate, hold and release. Every decision except approve needs a note.
- This is the minimum the milestone needs. The full Super Admin redesign is not started.

## 3. Listing, trial and payment rules

- **Trial:**
  - On first approval, the vendor gets a free-listing slot if one is left. There are 50 slots, counted atomically in `VendorProgram`.
  - The slot is kept for the vendor. The 30 days only start when the vendor presses Start free listing and confirms (`consent: true`).
- **No automatic charging:**
  - No card is saved and there is no Paystack subscription or plan.
  - When the trial or a paid period ends, the listing is simply hidden.
- **Paid period:** a one-off ₦3,000 payment buys 30 days.
  - It can only be bought when 5 days or fewer are left. The new days start when the current trial or paid time ends, so nothing is lost.
  - Payments are verified through the callback and through the webhook (`metadata.paymentType = "vendor_listing"`). Each payment is claimed atomically, so it extends the listing only once.
- **Nothing is deleted:** expiry, pause, cancellation, suspension and holds all keep the profile, photos, inquiries and history.
- **When a listing shows:** it must be approved, not on hold, not paused, and have `visibleUntil` in the future.

## 4. Switches (both off by default)

| Where | Variable | Effect when not `"true"` |
|---|---|---|
| server | `VENDOR_MARKETPLACE_ENABLED` | `/api/vendors`, `/api/marketplace` and `/api/vendor-admin` answer 404 `VENDOR_MARKETPLACE_DISABLED` |
| client build | `VITE_VENDOR_MARKETPLACE_ENABLED` | vendor routes and the workspace links in the menu are not shown |

Both are documented in the `.env.example` files. The local QA harness turns both on. Production stays off until launch is approved.

## 5. Tests

- Server jest: 584/584. One password-reset test timed out while the PC was under heavy load and passed on a rerun.
- Integration tests against a real MongoDB replica set: 84/84.
  - vendor marketplace 9;
  - One-Send 10;
  - features 7;
  - guests 5;
  - payments 20;
  - workspace 25.
- Vendor integration tests cover:
  - the same-account workspace;
  - private drafts;
  - completeness checks;
  - approval and trial slot reservation;
  - trial consent with no payment record;
  - no early paid period;
  - slot exhaustion;
  - Paystack verify and webhook claiming the payment once, with days carried over;
  - search visibility;
  - inquiries and their limits;
  - reports and holds;
  - nothing deleted on expiry;
  - the switch being off.
- Client vitest: 291/291, including 9 tests for the vendor screens (sign-in redirect, activation, trial consent, Paystack confirm, inquiries, browse and search, sending an inquiry, Super Admin only, verification and approval). Some tests needed `--testTimeout=60000` on the loaded machine.
- ESLint is clean, and `vite build` passes.
- Browser journey on the local QA app with synthetic accounts:
  1. an organizer switches to the vendor workspace;
  2. builds a profile and uploads 3 photos;
  3. submits it;
  4. an admin verifies and approves it (slot 1 of 50);
  5. the vendor confirms the free trial;
  6. the listing appears in search;
  7. a signed-out planner sends an inquiry;
  8. the inquiry shows up in the vendor's inbox.
- Screens checked at 320, 375, 390, 768 and 1280 px, in light and dark, with no horizontal overflow.

## 6. Known limitations

- Inquiries are stored and shown in the workspace only. No email or WhatsApp notification is sent to vendors yet.
- There are no renewal reminders before a listing ends.
- Images are not checked for content. The reviewer approves the portfolio by eye.
- There are no reviews or ratings, and no map or distance search.
- Super Admin access uses the existing hardcoded owner check. A role or permission system belongs to the Super Admin redesign.
- Paystack ran in test mode only, through the harness's fake checkout. A real Paystack test-key run is still needed before launch.

## 7. Next steps

1. Run a Paystack test-key checkout on staging.
2. Send vendors an email or WhatsApp notice for new inquiries, and renewal reminders 5 days and 1 day before a listing ends.
3. Add tests for the profile editor and portfolio upload screens.
4. Decide the launch date, then turn both switches on.
5. Fold vendor review into the Super Admin redesign.
