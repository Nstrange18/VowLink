# Parity review: original wedding dashboard and Your events

19 December 2026. This replaces the morning's list of 15 differences. Only two things were
changed in this round: the gallery (now one shared Gallery & Memories feature) and the guest
link security issue. Everything else below is a report for your decision.

Each area is marked as one of:

- **Same**: both dashboards behave alike.
- **Missing**: one side does not have it at all.
- **Hidden or restricted**: it exists but is behind a plan or not easy to find.
- **Different**: both have it, built differently.

The last column says whether it should become one shared feature or stay specific to one side.

| Area | Original wedding dashboard | Your events | Status | Recommendation |
| --- | --- | --- | --- | --- |
| Gallery and slideshow | Slideshow of Memories, Plus 5 and Pro 15 photos | Gallery existed but was locked until a plan was bought, and was a plain stage with arrows | **Fixed in this round** | Unified (see below) |
| Invitation designs | 88 designs | 88 designs | **Fixed in this round**: open on every plan on both | Unified; next, one picker on the original Templates page (approved 19 December) |
| Background music | Soundtrack or own file, starts on the guest's tap, Plus and Pro | None | Missing on events | Unify, with the same "starts on the guest's tap" rule and the same plans |
| Wishes | Guests leave wishes on the page, shown in a wall | Wishes with moderation (approve or hide) | Different | Unify on the events version: moderation is better for every event |
| Gifts and registry | Bank details plus a honeymoon fund paid through Paystack | Bank details only (gift payments switched off) | Restricted on events | Keep separate for now. Online gift payments move real money and need their own review |
| Schedule | Wedding timeline (order of the day) | Schedule with times, next-day items and locations | Different | Unify on the events version, with wedding defaults |
| Guest management | One link per guest, bulk create on Plus and Pro, sender group (bride, groom, both) | Guest list with CSV import and checks, open registration links | Different | Unify the list and import; keep sender group as a wedding-only field |
| RSVP and party sizes | Allowed guests per link, RSVP form | Same RSVP form, people counted toward the plan's people limit | Different limits | Closes when you choose a launch date for people-based limits (`UNIFIED_PLAN_LIMITS_FROM`, still unset) |
| QR check-in and ushers | Plus check-in, Pro staff (usher) check-in with PIN | Plus check-in, Pro staff check-in with PIN | Same | Already aligned; could share one screen later |
| Seating | Pro seating chart | Pro seating tables | Same plan, separate code | Unify the screen later; low risk |
| Notifications and reminders | Pro bulk WhatsApp reminders (Cloud API, 100 complimentary sends) | In-app notifications; One-Send WhatsApp with purchased credits; manual WhatsApp share with a 24-hour reminder cooldown | Different | Keep separate as decided on 18 December (D1) |
| Invitation customization | Colours, lettering, own artwork, couple portrait page background | Colours, lettering, own artwork, line colour for originals, cover photo | Mostly same | Couple portrait page background stays a wedding guest-page feature |
| Animations | Envelope opening on original designs; library designs use the four openings | Four openings | Same for library designs | Keep the approved openings; the one-picker work brings them to originals too |
| Image downloads | Invitation image download | Invitation image download | Same | Already aligned |
| Entitlements | Plan per account (Classic, Plus, Pro) | Plan per event | Different by design | Keep: an event plan never transfers, and existing wedding plans are preserved |
| Countdown, map picker, wedding-day banner | On the original guest page | Date, venue and schedule only | Missing on events | Unify the countdown and map picker; the banner is wedding-only |
| Guest light and dark switch | Guests can switch | Follows the design | Missing on events | Unify |
| Postpone, cancel, archive, clean-up | None | Full lifecycle with guest notices | Missing on originals | Event-specific for now |
| Time zones, online and hybrid events | None | Yes | Missing on originals | Event-specific |
| AI wording and AI backgrounds | Credits | None | Missing on events | Decide later |

## What changed in this round

### 1. Designs open on every plan

All 88 designs, colour and lettering changes, and custom invitation artwork are open on every
plan on both dashboards, including free preparation before a plan is bought. The original
Free/Plus/Pro design locks are gone on the server (`PUT /auth/me`, event invitation
publishing) and in the screens (Settings, Templates, Billing, the event builder and gallery).
Plans now differ by capacity, features and automation. Prices are unchanged: Classic ₦1,500
for 20 people, Plus ₦2,000 for 100, Pro ₦5,000 for 500. The people-limit launch date is still
unset.

Kept as plan features because they are guest-page features rather than design: page
background templates and the couple portrait background, music, the gallery, check-in,
seating and WhatsApp tools.

Three things on the original guest page still differ for Classic accounts and were left alone
so that published invitations do not change: decorative ornaments and the envelope accent use
default colours, the "Powered by VowLink" mark shows, and the map picker is hidden. These need
your decision.

### 2. Gallery & Memories (one feature for both dashboards)

**Why it was missing on events.** The event gallery existed, but the menu showed it locked
until the event had Plus or Pro, and it was a plain picture stage. The original Slideshow of
Memories was much richer.

**What it does now, on both dashboards:**

- Upload, replace (keeps the photo's place and caption), remove and reorder.
- Optional captions, up to 140 characters.
- Your own heading and an optional line under it. Defaults by event type: Our Memories
  (wedding), Through the Years (birthday), Event Highlights (conference), Gallery (custom).
  Original weddings keep "Love Story · Our Gallery" until the couple writes their own, so
  existing galleries look the same.
- Show or hide the section without losing photos.
- A live guest preview in the editor.
- Three layouts: the original slideshow (same crossfade, 4-second autoplay, counter, arrows,
  progress bars and thumbnails), grid and masonry. Autoplay pauses on hover, on focus, in a
  background tab, and is off for guests who prefer less motion. There is no audio.

The invitation cover photo stays separate and does not count toward the gallery. Limits are
unchanged: Classic 0, Plus 5, Pro 15. Existing wedding galleries keep their photos, order and
look; the new settings are only stored when a couple changes them.

### 3. Guest link security

`PUT /api/invitations/:id` now saves only an explicit allow-list: guest name, greeting,
personal message, phone number, category, sender group and allowed guests, each checked for
type and length. The owner, link address, check-in token and history, RSVP state, WhatsApp
records and revisions can no longer be changed from the browser. Another couple's link
returns "not found".

While testing this I found a second, more serious problem in the same area and fixed it:
`DELETE /api/auth/gallery-photo` deleted any stored photo whose address it was given, from
any signed-in account. It now deletes only photos in the caller's own gallery.

Both have regression tests in `server/integration/original-dashboard-replica.test.cjs`.

## Gallery limits of 3, 10 and 25: what it would mean (not changed)

| | Today (0 / 5 / 15) | Option (3 / 10 / 25) |
| --- | --- | --- |
| Most photos per invitation | 15 | 25 |
| Storage per full Pro gallery | about 4 to 9 MB on originals (cropped to WebP, 250 to 600 KB each); up to 75 MB on events | about 7 to 15 MB on originals; up to 125 MB on events |
| Classic | No gallery | Gains a 3-photo gallery |

- **Storage and delivery.** Photos are stored on Cloudinary. Original weddings crop and convert
  photos to WebP in the browser before upload. Event uploads are stored as sent, up to 5 MB
  each. Before raising limits, events should resize and convert to WebP the same way, which
  cuts storage and guest data use by roughly four to ten times. Delivery cost grows with each
  guest who opens the gallery, so the larger Pro gallery matters most on big guest lists.
- **Guest experience.** 25 photos is still comfortable in the slideshow (thumbnails scroll),
  grid and masonry. Photos already load lazily.
- **Code changes needed.** Raise `GALLERY_MAX_PHOTOS` (15 to 25) in
  `server/utils/workspaceFeatures.js`, the plan limits in `server/utils/eventPlans.js`,
  `normalizeGalleryLimit` in `server/routes/authRoutes.js`, the original Settings screen
  copy, Billing copy and the plan tests. Giving Classic a gallery also means unlocking the
  original gallery editor for Classic.
- **Pricing.** At current prices, Classic gaining 3 photos is a small storage cost per event.
  The bigger risk is Pro galleries at 25 photos stored at full size on events, which the WebP
  conversion above addresses.
