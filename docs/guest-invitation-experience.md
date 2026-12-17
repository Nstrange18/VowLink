# Guest invitation experience: original page compared with today

Local only, on `codex/event-workspace-foundation`. Nothing here is deployed.

## 1. Parity checklist

| Original wedding page | Now | Status |
|---|---|---|
| Full-screen cover with a round "Open" seal, slides up in 1s | Four openings the organizer chooses: Classic Envelope, Modern Envelope, Digital Reveal, Direct Open | Restored and extended |
| Text arriving line by line | Card lines arrive one after another once the opening clears | Restored, shorter |
| Live countdown (days to seconds) | Same countdown hook, for events with a start time; days only without one | Restored |
| Ornaments, frames, gold dust | Frames and ornaments reused on Minimalist and Floral; each template has its own moving background | Adapted |
| Falling icons on the wedding day | A short burst when a guest replies "Yes" | Adapted |
| Card shimmer, glow, constant floating | Left out: constant movement behind text was distracting | Dropped on purpose |
| Music, played after the guest taps Open | Not carried over; nothing plays sound | Dropped on purpose |
| Couple photo blurred across the page | Organizer photo in the card or Summit hero | Simplified |
| Download the invitation as an image | Not available on new events; the entry pass can be saved | Gap |
| "Scroll for details" cue | Countdown and details follow the hero directly | Not needed |
| Wish wall, registry, map, entry pass | All present | Preserved |

The original `/invite/…` page itself is unchanged.

## 2. Enhancements, ranked

| # | Enhancement | Guest impact | Effort | Performance cost | State |
|---|---|---|---|---|---|
| 1 | Openings, with skip | High | Medium | None measurable: CSS only | Done |
| 2 | Summit as an event website (DevMeet) | High | Medium | Low: one SVG and CSS | Done |
| 3 | A distinct setting per template | High | Medium | Low: up to 20 small shapes, paused off screen | Done |
| 4 | Preview that uses the guest page itself | High for organizers | Low | None | Done |
| 5 | Live countdown, line-by-line and scroll reveals | Medium | Low | None | Done |
| 6 | Burst after a "Yes" | Medium | Low | Under 3 seconds | Done |
| 7 | Accent colours kept readable on both themes | High when it goes wrong | Low | None | Done |
| 8 | Save the invitation as an image | Medium | Medium | Loads on demand | Next |
| 9 | Speakers and sessions for tech events | High for conferences | Large | Low | Later, needs new fields |
| 10 | 3D VowLink heart on the landing page | Low to medium | Medium | High | See section 4 |

## 3. How it behaves

- `opening` is saved with the invitation design. Already published invitations that never chose one stay on Direct Open. Drafts start on the suggestion for their event type.
- An opening plays once per browser tab visit. Skip and Escape work at any time. It is left out for guests who prefer reduced motion, for cancelled or postponed events, and for guests who already replied and open the invitation on the day.
- The invitation is loaded behind the opening, so skipping is immediate. From tap to invitation is about 2 to 3 seconds.
- Both envelopes are one drawn paper object (`InvitationEnvelope.jsx`). Classic has folded sides and a wax seal with the hosts' initials; Modern has a clean pocket and an Open tab. `envelopeTone` picks the paper, light and type: romantic, festive or sleek. The organizer's accent colours the lining and the closure.
- `InvitationExperience` renders both the guest page and the organizer's full preview.
- Scroll reveals use a browser feature that some browsers lack. Those show the sections without movement.

## 4. Spline: separate recommendation

**Do not use Spline for the envelopes or the digital reveal.** They must appear instantly on a phone with a weak connection. In CSS they weigh a few kilobytes and take each event's own names and colours; a 3D scene would not do either well.

**One scene is worth trying: the VowLink heart on the landing page.** It is the brand's own object, seen on a page where nobody is waiting to reply.

- **Object:** the existing two-strand gold heart, one mesh, one brushed-gold material, one soft key light and one rim light. No text, floor or background.
- **Motion:** one slow turn of about 12 degrees each way over 8 seconds.
- **Interaction:** leans up to 8 degrees toward the pointer. Nothing on touch.
- **Placement:** landing hero only, in the space of the current heart image. Not on sign-in or any invitation.
- **Loading:** show `vowlink-mark.webp` first. Load the scene after the page is idle and the heart is visible, only on screens 900px and wider. Fade it over the image when its first frame is ready.
- **Fallback:** keep the image for no WebGL, reduced motion, data saver, slow connections or any error.
- **Limit:** drop it if engine plus scene pass 1 MB compressed, or if the landing page's main content appears later than today. This needs measuring with the real scene; no scene exists yet.

Making it needs the heart modelled in a Spline account, which is the owner's decision.
