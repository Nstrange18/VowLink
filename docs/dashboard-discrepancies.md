# Parity review: original wedding dashboard and Your events

Updated 20 December 2026 (check-in plans and guest theme), first written 19 December 2026 (evening), after the check-in, media security and parity round, plus the follow-up that closed Plus check-in search, the usher scanner and the one-screen card fit.
Nothing below was built automatically; each open item is for your decision.

## Closed in the evening round

- **Check-in:** organizers on both dashboards open check-in mode from their own dashboard
  with their own account (QR scanning with an in-page camera that also works on iPhone,
  arrival totals, and on Pro search, manual check-in, party sizes and seating). Usher
  access is unchanged. Both systems now record organizer versus usher, refuse a pass from
  another event, and write each check-in once even when two phones scan together.
- **Media uploads:** couple photos, card backgrounds, music, event cover photos and wedding
  artwork go through checked routes that read the real file, refuse anything else and
  never fetch a web address. Saved addresses must be the couple's own upload, a built-in
  file, a listed soundtrack, a Spotify link or the value already saved. New cover photos,
  couple photos and artwork are optimized (artwork at a higher quality that keeps lettering
  sharp, never stored larger than uploaded). Existing images were not reprocessed.
- **Background music:** events on Plus and Pro have the same soundtracks and own-file
  option, guest-started, with pause and mute.
- **Guest light and dark switch:** the existing switch works on every event guest page
  after the opening, including schedule, gallery, wishes and RSVP; card colours stay.
- **Guests' starting theme (20 Dec):** event organizers can choose dark, light or match the
  device, as couples can on original weddings. Left blank, guests keep their own theme, so
  published invitations look the same. A guest's own saved choice always wins.
- **Wishes moderation:** original weddings can approve, hide, remove and restore wishes,
  and optionally approve before they show. Published wishes stay as they were. Events
  gained remove and restore.
- **Postpone and cancel:** original weddings can postpone (new date or to be announced),
  cancel, or restore, with guest notices. Cancelled weddings stop new replies, gift
  details, purchases and automated sends. No retention or deletion job applies.
- **Schedule:** the wedding timeline uses the events schedule rules (end times,
  after-midnight moments, time order, server checks). Older timelines are untouched until
  edited.
- **Guest import:** the wedding bulk import is reviewed on the server with a preview
  (problems, duplicates, capacity). The wedding CSV format is unchanged. The wedding RSVP
  export is now formula-safe.
- **Guest import and export on every plan (20 Dec 2026):** CSV import and export are on
  Classic, Plus and Pro on both dashboards (weddings used to need Plus to import and Pro to
  export). Unpaid event drafts can prepare and import their list; weddings still need a
  plan first, as their links go live at once. Capacity is counted in people (party sizes
  and plus-ones included) and checked on the server under a lock for adding a guest, an
  import, a bigger party, turning plus-ones on, public registration, checkout and
  publishing. Older weddings keep D3 (whichever allowance is bigger). The import review
  shows current guests, new guests, duplicates and invalid rows, the total, the places left
  and any amount over; an import over the limit is refused whole, never cut short.

## Closed earlier today

- **Invitation designs:** all 88 designs open on every plan on both dashboards.
- **Gallery & Memories:** shared, Classic 3, Plus 10, Pro 25, optimized on the server.
- **Ornament colours, maps and directions:** open on every plan on both dashboards.
- **Branding:** "Made with VowLink" footer on new invitations; any paid plan can hide it.

## Remaining differences

### 1. Genuine missing functionality

| Area | Original wedding dashboard | Your events | Suggestion |
| --- | --- | --- | --- |
| Countdown on the guest page | Live countdown | Days-to-go in the "at a glance" card | Align the look if you want them identical |
| Theme switch during the opening | The opening covers the switch on both | Same | Fine as is; guests switch right after opening |
| Archive and clean-up | Not offered to original weddings (as asked) | Full lifecycle | Leave unless you decide otherwise |
| Open registration links | None | Events only | Decide whether weddings want it |
| Import idempotency | A double-submitted wedding import is caught as duplicates | Events use an import key | Fine for launch |
| AI wording and AI backgrounds | Credits (switched off for launch) | None | Decide after launch |

### 2. Intentional event-specific differences

| Area | Difference | Why it stays |
| --- | --- | --- |
| Plans | Per account on original weddings, per event on events | An event plan never transfers, and existing wedding plans are preserved |
| Couple portrait page background | Original weddings only | A wedding guest-page feature |
| Wedding-day banner and sender group (bride, groom, both) | Original weddings only | Wedding-only concepts |
| Time zones, online and hybrid events | Events only | Original weddings are in-person, single-time-zone |
| Opening suggestions by event type | Events suggest an opening per type | Original weddings default to the envelope they always had |
| Gallery default headings | "Love Story / Our Gallery" on original weddings; per-type headings on events | Existing galleries keep their look |

### 3. Commercial entitlement differences

| Area | Original wedding dashboard | Your events | Note |
| --- | --- | --- | --- |
| People limits | Classic 20, Plus 100, Pro 500 people, counted per link today | Counted as people (party sizes) | Closes on the launch date for people-based limits (`UNIFIED_PLAN_LIMITS_FROM`, still unset) |
| WhatsApp | Pro bulk reminders with 100 complimentary sends | One-Send with purchased credits; manual share with a 24-hour cooldown | Kept separate as decided on 18 December |
| Gifts | Bank details plus a honeymoon fund paid through Paystack | Bank details only; gift payments off | Online gift payments need their own review |
| Music | Plus and Pro | Plus and Pro | Same plans now |
| Check-in (final, 20 Dec) | Classic: none. Plus: check-in mode with QR scanning, guest search, manual check-in and undo, plus usher PIN access with QR scanning. Pro: everything in Plus, advanced usher guest search and seating | Same | Enforced on the server and shown the same way on both dashboards, pricing pages and tours |
| Unpaid preparation | Gallery read-only; footer cannot be hidden | Gallery locked until a plan; footer cannot be hidden | Same rule, different screens |

### 4. Security or reliability issues

| Issue | Status |
| --- | --- |
| Unchecked couple photo, music and background uploads | Fixed (checked routes, owned uploads, old route kept with the same checks) |
| Any address accepted for music, couple photo and backgrounds | Fixed (unchanged values keep working, so existing pages are untouched) |
| Cover photos and wedding artwork stored as sent | Fixed for new uploads; existing files left as they are |
| Wedding check-in could double-record on simultaneous scans | Fixed (atomic write) |
| Wedding RSVP export could carry spreadsheet formulas | Fixed |
| Wedding bulk import trusted the browser | Fixed (server review) |
| Optimization runs on the API server (2 to 5 seconds per phone photo) | Open: watch after launch; move to a worker queue if needed |
| `sharp` is native | Checked: declared in server dependencies; a clean `npm ci` from the lockfile installs the Linux x64 build Render needs |
| Older photos not re-optimized | Intentional, as asked |
| Event usher staff page had no in-page scanner | Fixed: ushers scan from their check-in page with the same scanner |

### 5. Minor visual differences

| Area | Difference |
| --- | --- |
| Guest page chrome | Original weddings use their own page and card layout; events use the shared event page |
| Map picker styling | The same picker, drawn in the original dark style on both |
| Settings layout | Original Settings uses numbered panels and tabs; the event builder uses numbered sections |
| Footer placement | Under the original invitation's last section; under the event page's sections |
| Old "Powered by VowLink" card mark | Still on Classic original invitations that have not chosen an option, so they look the same as before |

## Gallery image optimization

Every new gallery photo on both dashboards goes through `server/services/imageOptimizer.js`
before storage:

- The real file content is decoded. Anything that is not a JPEG, PNG or WebP, does not match
  its declared type, is under 200 pixels on its shortest side, is more than 8:1, or is over
  50 megapixels is refused. Uploads can be up to 12 MB.
- The photo is turned upright from its EXIF orientation and shrunk only if its long edge is
  over 2560 pixels. It is saved as WebP (quality 82 for photos, 90 with full alpha for images
  with transparency). All metadata is dropped: EXIF, GPS location, XMP and comments.
- A WebP under 900 KB, with no metadata and within 2560 pixels, is stored as it came, so it
  is not recompressed.
- Original-dashboard gallery photos now go through `POST /api/auth/gallery-photo`, which
  records each upload as the couple's own. A photo can only join a gallery from that list, so
  nobody can add, and then delete, a file that belongs to someone else.

Measured on representative photographs: Windows' own wallpaper photographs, re-encoded the way
phones and the dashboard produce them. Quality is measured at display size against the
original. PSNR above 40 dB and SSIM above 0.97 are visually indistinguishable.

| Test image | Before | After | Smaller by | Stored size | Metadata after | PSNR | SSIM |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Phone photo 1, JPEG 4032×3024 with GPS | 1,475 KB | 259 KB | 82% | 2560×1920 | none | 43.3 dB | 0.980 |
| Phone photo 2, stored sideways (EXIF orientation 6) | 1,303 KB | 278 KB | 79% | 1920×2560, upright | none | 41.9 dB | 0.976 |
| Phone photo 3, JPEG 4032×3024 with GPS | 1,273 KB | 144 KB | 89% | 2560×1920 | none | 46.0 dB | 0.992 |
| Dashboard crop, JPEG 2400×2400 | 364 KB | 94 KB | 74% | 2400×2400 | none | 45.8 dB | 0.991 |
| PNG photo 3000×2000 | 3,816 KB | 76 KB | 98% | 2560×1707 | none | 45.8 dB | 0.985 |
| PNG with transparency 1600×1600 | 2,200 KB | 231 KB | 90% | 1600×1600, alpha kept | none | 52.1 dB | 0.998 |
| Already optimized WebP 1600×1200 | 107 KB | 107 KB | kept as it came | 1600×1200 | none | n/a | n/a |

A full 25-photo Pro gallery is now roughly 4 to 7 MB, instead of up to 125 MB at the old
event upload size.

## Published invitations

Nothing changes for a published invitation until its organizer chooses:

- Original weddings store guest page options only when the couple picks one in Settings. Until
  then, Classic keeps default ornament colours, venue text without the map picker and its old
  card mark, and Plus and Pro keep their colours, maps and no footer.
- Events published before the footer existed keep no footer until the organizer switches it
  on.
- Existing gallery photos, order, captions and layouts are untouched, and no gallery is
  shortened.
