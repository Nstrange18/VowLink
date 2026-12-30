# Milestone 2 security review: photos, registration and guest exports

Reviewed 11 Dec 2026 on `codex/event-workspace-foundation`. Local review only. Nothing here changes production.

## Invitation photo upload

- **Route:** `PUT /api/events/:id/invitation/photo` uploads or replaces the photo. `DELETE` on the same route removes it. Both need the signed-in event owner; any other account gets 404.
- **Shared rules:** the route reuses the gallery's media storage and checks. Only JPEG, PNG and WebP up to 5 MB are accepted, and the file's bytes must match the declared type. Uploads are limited to 40 per 15 minutes.
- **Free preparation:** every plan, including free preparation, can add a photo, so an organizer can finish the design before paying. There is one photo per event.
- **Storage key:** stays on the server. Clients never send it and never receive it, and the guest view shows only the image URL.
- **Replace and remove:** the stored file is deleted after a replace or remove. If two replacements happen at the same time, only one wins, and the losing upload is deleted.
- **Design saves:** a normal design save keeps the photo. Placement (`banner` or `portrait`) is an ordinary design field.
- **Referrer:** images load with `referrerPolicy="no-referrer"`, so the storage host never sees guest invitation URLs.
- **Known gap:** deleting an event does not yet delete its stored photo files. Gallery photos have the same gap. This belongs with the Milestone 6 lifecycle work, and the brief says no deletion jobs are switched on.

## Public registration

What is enforced:

- **Who can register:** registration only works when all of these hold:
  - the release flag is on
  - the event is published, ready and owned by an existing account
  - it has a paid plan
  - the organizer has switched registration on
- **Capacity:** checked inside a transaction that locks the event (`guestWriteRevision`). The limit is the lower of the plan's remaining people and the organizer's optional cap. Concurrent registrations cannot overshoot it; the integration test sends three at once against a cap that fits two.
- **Duplicates:**
  - An email can be used once per event. Matching ignores capitals and surrounding spaces.
  - A phone number can be used once among registrations.
  - There is also a unique `creationKey` derived from the email hash.
  - A duplicate gets 409 and no invitation link.
- **Party size:** limited by the organizer's setting (1 to 10).
- **Deadline:** registration stops after the RSVP deadline.
- **Data exposure:** the public page shows only open, full or closed and the largest party allowed. It never shows the guest count, the cap, other registrants or the organizer's details.
- **Rate limits:**
  - Registration: 30 per 10 minutes per IP. This is generous because venue networks share one IP.
  - Page reads: 120 per 10 minutes per IP.
- **New in this pass:** request bodies on `/api/public-events` are capped at 64 KB, down from the app-wide 50 MB.

Limitations, documented rather than solved:

- **Email is not verified.** "Each email can register once" stops accidental repeats, but it does not prove who someone is. A person can register again with another address they control, including Gmail aliases such as `name+1@gmail.com` or dotted variants. Organizers should treat registrations as self-declared. Adding email or phone verification (a one-time code or a confirmation link) would need an email or SMS provider and is a separate decision.
- **The list can be filled with fake sign-ups.** Someone who has the registration link could use many IP addresses and invented emails until registration is full. The organizer's cap and the ability to remove guests limit the harm. A CAPTCHA or verification step would be the next layer.
- **Membership can be probed.** Because an email already on the private guest list is refused as a duplicate, someone with the link could test whether a specific email is invited. The rate limit slows this down, and the reply never says which list matched.

## CSV export

- **Authorization:** only the owner can download the export. The query is scoped to both the event and the owner, and revoked guests are left out. Another account gets 404, which is covered by an integration test.
- **Formula injection:**
  - Cells that a spreadsheet could run as a formula are prefixed with `'`.
  - This applies to cells starting with `=`, `+`, `-`, `@`, tab, carriage return or newline. It also applies when the sign comes after leading spaces, and to the full-width `＝ ＋ － ＠` forms.
  - Unit tests cover each case.
- **Personal links:** each invitation link works like a password for that guest. The export carries all of them, so:
  - Responses are sent with `Cache-Control: no-store, private`.
  - In production, links are built from the configured `CLIENT_URL`; the request's Origin header is only used locally.
  - The exported file should be shared like a password list. If a file leaks, removing and re-adding the affected guests issues new links; old links stop working once a guest is removed.
