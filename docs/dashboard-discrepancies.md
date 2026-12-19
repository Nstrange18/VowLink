# Parity review: original wedding dashboard and Your events

Updated 19 December 2026, after the final entitlement and compatibility round. This replaces
the earlier list. Nothing below was built automatically; each item is for your decision.

## Closed today

These are no longer differences:

- **Invitation designs:** all 88 designs are open on every plan on both dashboards. The
  original Templates page now has a single picker with the shared preview, openings, colour,
  lettering and image download.
- **Gallery & Memories:** one shared feature on both dashboards, with the same allowances on
  both: Classic 3, Plus 10, Pro 25. All three layouts and every control are open on every paid
  plan. Photos are optimized on the server (see "Gallery image optimization" below).
- **Ornament colours, maps and directions:** open on every plan on both dashboards. Event
  directions now open the same map picker as the original page (Google Maps, Apple Maps or
  Waze).
- **Branding:** the subtle "Made with VowLink" footer shows by default on new invitations,
  and any paid plan can hide it on both dashboards. Published invitations keep their current
  look until the organizer chooses an option.
- **Guest link edits and gallery deletes** are allow-listed and owner-checked (fixed earlier
  today).

## Remaining differences

### 1. Genuine missing functionality

| Area | Original wedding dashboard | Your events | Suggestion |
| --- | --- | --- | --- |
| Background music | Soundtrack or own file, starts on the guest's tap (Plus, Pro) | None | Share it, with the same tap-to-start rule and plans |
| Countdown on the guest page | Live countdown | Days-to-go countdown in the "at a glance" card | Mostly closed; align the look if you want them identical |
| Guest light and dark switch | Guests can switch | Follows the design's tone | Share it |
| Wishes moderation | Wall without moderation | Approve or hide each wish | Bring moderation to original weddings |
| Schedule | Wedding timeline | Schedule with times, next-day items and locations | Move original weddings to the events schedule with wedding defaults |
| Guest list import | Bulk create on Plus and Pro | CSV import with checks, open registration links | Share the import; keep sender group as a wedding-only field |
| Postpone, cancel, archive and clean-up | None | Full lifecycle with guest notices | Add to original weddings if couples ask |
| AI wording and AI backgrounds | Credits (AI generation is switched off for launch) | None | Decide after launch |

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
| Music and page backgrounds | Plus and Pro (Pro for some backgrounds) | Not on events | Decide the plan if music comes to events |
| Unpaid preparation | Gallery read-only; footer cannot be hidden | Gallery locked until a plan; footer cannot be hidden | Same rule, different screens |

### 4. Security or reliability issues

| Issue | Risk | Suggestion |
| --- | --- | --- |
| `POST /api/auth/upload` (couple photo, music, custom backgrounds) accepts any file type up to the 50 MB request limit and stores it on Cloudinary, with no content check | A signed-in account can store arbitrary files | Give each purpose its own checked route, as the gallery now has |
| `PUT /api/auth/me` accepts any address for `musicUrl`, `couplePhotoUrl` and `customCardBg` | A couple can point their own page at outside content; it does not affect other couples | Accept only VowLink-issued or built-in addresses |
| Invitation cover photos and the original "Your own artwork" upload are checked but stored as sent (up to 5 MB, metadata kept) | Larger pages; a phone photo's location may stay in the file | Reuse the gallery optimizer for these uploads |
| Photo optimization runs on the API server (about 2 to 5 seconds per full-size phone photo on this 4-core laptop under load) | Many uploads at once could slow other requests | Watch it after launch; move to a small worker queue if needed |
| `sharp` is a native module | The server's deploy must install the right platform build | Run `npm ci` on the target platform, as usual |
| Gallery photos stored before today are not re-optimized | None for guests (they already work); some older event photos are large | Leave them, as asked; optional one-off clean-up later with the organizer's consent |
| Event upload rate limit raised from 40 to 100 per 15 minutes per IP | Needed for 25-photo galleries plus replacements | Fine for launch |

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
