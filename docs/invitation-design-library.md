# Invitation design library

Twenty-eight designs plus "Your own artwork" (target: 40). Every place that shows an invitation (gallery, editor, guest page, downloaded image) renders the same card component.

## Where things are (`client/src/pages/events/`)

| File | Job |
| --- | --- |
| `invitationTemplates.js` | One entry per design: categories, moods, keywords, starting style, palettes, headline box, photo support. Also the suggestion rules. |
| `InvitationFront.jsx` + `invitationFronts.css` | Layout, lettering and colours of the designs that have their own composition. |
| `InvitationFrontArt.jsx` | Their drawn artwork (SVG, no remote files). |
| `InvitationFrontArtLibrary.jsx` + `invitationFrontsLibrary.css` | Artwork and styles of the second wave (Universal and Technology). |
| `InvitationFrontArtWave3.jsx` + `invitationFrontsWave3.css` | Artwork and styles of the third wave (Wedding, Birthday, Heritage, Graduation, Technology). |
| `InvitationMotif.jsx` + `invitationDesigns.css` | Artwork of the original eight. |
| `InvitationGallery.jsx` | Shortlist, filters, optional mood, own-artwork upload. |
| `invitationImage.jsx`, `DownloadInvitation.jsx` | Download as card (1620 px wide portrait) or story (1080 x 1920), PNG or JPEG. |

The server accepts design ids, fonts and moods listed in `server/utils/eventInvitationContracts.js`. A unit test fails if the two lists differ.

## Adding a design

1. Add the id to `INVITATION_TEMPLATES` on the server and an entry in `invitationTemplates.js`.
2. Add its artwork to `InvitationFrontArt.jsx` and its styles to `invitationFronts.css`. Sizes use `--u` (1/540 of the card width) so every size is the same picture.
3. Check a short name, a very long name, no date, a photo and a 320 px phone, then download it.

## Categories

Each design has one `category`, used only for browsing: Universal, Technology & Professional, Wedding & Romantic,
Birthday & Celebration, Heritage & Cultural, Graduation & Milestone. Universal sits beside Recommended in the gallery.
A category never limits which events can use a design.

| Wave | Designs | Category |
| --- | --- | --- |
| 1 (16) | Modern Romance, Royal Heritage, Floral, Atelier | Wedding |
| | Golden Hour, Pop Art Party, Confetti | Birthday |
| | Neon Grid, Corporate Editorial, Summit | Technology |
| | Heritage Patterns, Sanctuary | Heritage |
| | Laurel | Graduation |
| | Photo Story, Minimalist | Universal |
| 2 (12) | Signature Line, Paper Cut, Ticket Stub, Terrazzo, Bauhaus, Postcard, Aurora, Big Date | Universal |
| | Terminal, Circuit Board, Blueprint, Keynote | Technology |
| 3 (12) | Pressed Botanical, Deco Fan, Lace Medallion, Starlit | Wedding |
| | Icing Drip, Mirror Ball, Pixel Party | Birthday |
| | Adire Indigo, Coral Beads | Heritage |
| | Cap Toss, Yearbook | Graduation |
| | Orbit | Technology |

The library is complete at 40: Universal 11 (plus "Your own artwork"), Technology 8, Wedding 8, Birthday 6, Heritage 4, Graduation 3.

## Suggestions

Plain rules, no AI: event category, then words in the event name, then the chosen mood, then whether there is a photo. Every design stays available to every event.

## Downloaded images

They never contain the guest's name, personal note, private link, QR code, reply or contact details. If a photo or font cannot load, the organizer is told and no file is made.

## Artwork and fonts

Drawn artwork is original to VowLink. Painted backgrounds are the files already shipped in `client/public/templates`. New fonts are open licence (OFL), installed from `@fontsource` and served by VowLink itself. Wave 2 added Instrument Serif, DM Serif Display, Big Shoulders Display, IBM Plex Mono, Fraunces, Archivo Black, Caveat, Syne, Bricolage Grotesque, Space Grotesk and Chakra Petch (all OFL-1.1). Wave 3 added Cinzel and Pixelify Sans (OFL-1.1). Designs whose display face is hard to read in paragraphs (Pixel Party, Orbit) keep it for the card and use a plainer face for the letter below. Big Shoulders Display is imported without the `.css` suffix because its package only exports `./*`.

Artwork rules for the image download: no SVG `id`s, filters or CSS `filter`; soft light (Aurora) is CSS gradients, paper shadows (Paper Cut) are offset shapes.

## Artwork compatibility

The December 2026 refresh changed the artwork of five original designs (Minimalist, Floral, Atelier,
Laurel, Confetti). A live invitation must not change look without its organizer's say, so invitation
settings carry `artwork`: `classic` or `refreshed`. There is no stored default and no migration:

- An invitation that was published, or has ever been published (`firstPublishedAt`), reads as
  `classic` and keeps the original artwork on the guest page, in the builder and in downloads.
- A draft that was never published reads as `refreshed`.
- Any design save stores the value it was read with, so it never shifts later.
- The builder shows a "Use the refreshed artwork" switch for such invitations. Picking a different
  design in the gallery uses the refreshed artwork, because that is what the gallery shows.

The original artwork lives in `ClassicArtwork.jsx` and `invitationClassic.css`; the refreshed rules
in `invitationDesigns.css` skip cards marked `art-classic`. New designs are unaffected.
