# One VowLink invitation experience

19 December 2026. Local only: nothing here was pushed, deployed or run against production.

The original wedding dashboard (`/admin`) and the universal event dashboard (`/events`) stay
technically separate. They now share one design registry, one card renderer, one set of
openings and one image download, so a couple and an event organizer choose from the same
library and their guests get the same experience.

## 1. What each system had

| | Original wedding dashboard | Universal event dashboard |
|---|---|---|
| Where designs are stored | On the account (`cardTheme`, `customCardBg`, 25 fine-tuning fields) | Per event (`invitationSettings`) |
| Built-in looks | 5 card themes: Floral, Minimalist, Navy, Stardust (animated), Whimsical Forest (animated), plus Plain | 40 composed designs in six categories |
| Backgrounds | 44 painted backgrounds, tier-locked (Classic 8, Plus 16, Pro 20), in `utils/templateLayouts.js` | None as backgrounds; some designs use the same paintings as artwork |
| Own artwork | Pro only: upload a card background, words drawn on top | Every plan: "Your own artwork", shown whole with the details as text |
| AI backgrounds | Yes (AI image credits) | No |
| Fine-tuning | Font (4), text colours per section, sizes per section, weight, alignment, vertical and horizontal offsets | Accent colour, lettering (signature plus 4), tone, photo placement; each design keeps its own composition |
| Opening | One full-screen envelope that slides up, coloured to the theme | Classic Envelope, Modern Envelope, Digital Reveal, Direct Open; played once per visit, skippable, off for reduced motion |
| Motion on the card | Plus fade-in, Pro shimmer, float and text reveal | Scene behind the card; motion kept to the page, not the words |
| Live preview | Settings page preview of the card | Live preview (desktop and phone), "View as guest", opening preview |
| Image download | Guest page only, one PNG of the card | Organizer: card or story, PNG or JPEG. Guest: card PNG. Never includes a guest's name or link |
| Recommendations | None (grouped by plan) | By event type, name and optional mood; every design always available |
| Published invitations | Change immediately when settings are saved | Explicit publish; refreshed artwork for five designs needs the organizer to switch it on |

## 2. What was not carried over, and what happens now

Original to universal:

- **All 44 painted backgrounds and the two animated themes (Stardust, Whimsical Forest)** are now
  in the shared registry as the "Original collection" (46 designs). Any event can use them.
  They are drawn from the original artwork and the original text colours and safe areas
  (`getTemplateLayout`), so each looks as it does on the original dashboard. Each keeps the
  plan it needs there: anyone can preview and save one; guests see it once the event's plan
  covers it (Classic, Plus or Pro). The server enforces this when publishing.
- **Floral, Minimalist and Navy themes** were already in the library: the event Floral and
  Minimalist designs keep the original theme artwork for invitations published before the
  refresh ("classic artwork"), and Navy is the "Royal Navy Gold Frame" background.
- **The sliding envelope** stays with original designs on the original dashboard. Library
  designs use the four shared openings instead, on both dashboards. The Classic Envelope is
  the shared equivalent, so we did not add a fifth opening.
- **Fine-tuning (per-section colours, sizes, offsets)** is not added to the library designs:
  each library design is composed to fit long names and phone screens without tuning, and
  per-section offsets would break that. Original designs keep all their fine-tuning.
- **AI backgrounds** stay on the original dashboard (they use account AI credits). Reported as a
  gap in the discrepancy report; not added without approval.
- **Pro card motion (shimmer, float, text reveal)** stays with original designs on the original
  dashboard. The ported originals on events have the gentle Stardust twinkle and Forest
  drift only, and nothing moves for guests who prefer less motion.

Universal to original:

- **All 40 designs and "Your own artwork"** are on the original dashboard's Templates page
  ("VowLink design library"), with the same gallery, recommendations, moods, live preview,
  "View as guest", the four openings with preview, and the card or story download in PNG or
  JPEG.
- **Own artwork** is open to every original plan through the library (the original custom
  background upload stays Pro, as before).
- **Guest page**: when a couple saves a library design, their guest links show it with the
  chosen opening and the shared image download. Everything else on the original guest page
  is unchanged: RSVP, personalised greeting and note, entry QR pass, music controls,
  countdown, gallery, schedule, FAQ, registry, wish wall and map.

## 3. The shared registry and renderer

- `client/src/pages/events/invitationTemplates.js` is the one registry: 40 library designs,
  "Your own artwork" and the 46 originals (`originalDesigns.js`, built from
  `utils/templateLayouts.js` so the backgrounds are listed once).
- `EventInvitationCard` and `InvitationFront` render every design. Originals go through
  `OriginalFront.jsx`, which reads the original colours and safe areas.
- The server holds the same lists: `LIBRARY_TEMPLATES` and the originals with their plans
  (`server/utils/originalInvitationDesigns.js`). A test checks the client and server match.
- `weddingAccountEvent.js` reads an original wedding account in the shape the renderer,
  openings and download expect (names, date, time, venue). It never writes anything.
- Adding a design later is one registry entry (plus its art), and it appears on both
  dashboards.

## 4. Published invitations keep their look

- **Original dashboard**: nothing changes unless the couple saves a library design
  (`User.inviteDesign`). Saving asks first ("Change what your guests see?"), and "Use original
  design" returns to the original card with its background and fine-tuning untouched. An
  account with no saved choice renders exactly as before.
- **Events**: existing events keep their template. The originals are new choices, so no
  published event changes. The December artwork refresh rule is unchanged.

## 5. Wedding features preserved

Couple names (both systems), personalised greetings and notes per guest, guest groups
(sender group on the original dashboard, categories on events), RSVP and its deadline,
QR entry passes and check-in, WhatsApp invitations (bulk on the original dashboard, One-Send
on events) and the original guest page sections are untouched. Library designs on the
original guest page show the guest's own greeting and note on the card.

## 6. Plan decisions (D1 to D4)

- **D1** Consumed WhatsApp credits stay spent. No retroactive deductions. Already the case:
  nothing re-counts past sends.
- **D2** Historical payment backfill is deferred until a controlled, read-only Paystack
  reconciliation. Nothing was backfilled; `scripts/assess-legacy-plan-alignment.cjs` stays
  read-only.
- **D3** Grandfathering and unified limits, prepared locally:
  - Plans bought before launch keep the original rule (Classic 1 link, Plus 100, Pro 500
    links, replies counted per link), including later upgrades.
  - An account whose first plan is paid on or after `UNIFIED_PLAN_LIMITS_FROM` is stamped
    `planLimitModel: "people"` when the payment is applied, and counts people like every event:
    Classic 20, Plus 100, Pro 500, including party sizes and plus-ones, across any number of
    links. A larger party on an existing link is checked too. Replies are not capped per link.
  - `UNIFIED_PLAN_LIMITS_FROM` is unset locally and in production, so nothing changes until a
    launch date is chosen. No production record was migrated.
- **D4** Upgrades charge only the current price difference and keep everything already bought
  (in place since 18 December; the upgrade does not change the limit model).

## 7. Tests

See the final report in the thread for the full run. New tests:
`server/tests/unified-invitations.test.cjs`, a D3 case in `server/tests/plan-pricing.test.cjs`,
integration tests for original designs on events (`event-payments-replica`) and people limits
on original weddings (`whatsapp-one-send-replica`, test K), and registry tests in
`client/src/pages/events/InvitationLibrary.test.jsx`.
