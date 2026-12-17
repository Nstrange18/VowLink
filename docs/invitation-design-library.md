# Invitation design library

Sixteen designs plus "Your own artwork". Every place that shows an invitation (gallery, editor, guest page, downloaded image) renders the same card component.

## Where things are (`client/src/pages/events/`)

| File | Job |
| --- | --- |
| `invitationTemplates.js` | One entry per design: categories, moods, keywords, starting style, palettes, headline box, photo support. Also the suggestion rules. |
| `InvitationFront.jsx` + `invitationFronts.css` | Layout, lettering and colours of the designs that have their own composition. |
| `InvitationFrontArt.jsx` | Their drawn artwork (SVG, no remote files). |
| `InvitationMotif.jsx` + `invitationDesigns.css` | Artwork of the original eight. |
| `InvitationGallery.jsx` | Shortlist, filters, optional mood, own-artwork upload. |
| `invitationImage.jsx`, `DownloadInvitation.jsx` | Download as card (1620 px wide portrait) or story (1080 x 1920), PNG or JPEG. |

The server accepts design ids, fonts and moods listed in `server/utils/eventInvitationContracts.js`. A unit test fails if the two lists differ.

## Adding a design

1. Add the id to `INVITATION_TEMPLATES` on the server and an entry in `invitationTemplates.js`.
2. Add its artwork to `InvitationFrontArt.jsx` and its styles to `invitationFronts.css`. Sizes use `--u` (1/540 of the card width) so every size is the same picture.
3. Check a short name, a very long name, no date, a photo and a 320 px phone, then download it.

## Suggestions

Plain rules, no AI: event category, then words in the event name, then the chosen mood, then whether there is a photo. Every design stays available to every event.

## Downloaded images

They never contain the guest's name, personal note, private link, QR code, reply or contact details. If a photo or font cannot load, the organizer is told and no file is made.

## Artwork and fonts

Drawn artwork is original to VowLink. Painted backgrounds are the files already shipped in `client/public/templates`. New fonts are open licence (OFL), installed from `@fontsource` and served by VowLink itself.
