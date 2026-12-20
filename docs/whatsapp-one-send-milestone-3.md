# Milestone 3: WhatsApp One-Send and credit billing for event workspaces

Status: implemented on `codex/event-workspace-foundation` and tested locally with simulated sending only. Nothing in this milestone has been pushed, merged or deployed.

## 1. What already existed and was reused

| Legacy piece | Where | How Milestone 3 uses it |
| --- | --- | --- |
| Send packs: 100 sends for ₦5,000, 250 for ₦12,000, 500 for ₦22,000 | `server/utils/whatsappCredits.js` (`WHATSAPP_SEND_PACKS`) | Unchanged. The same three packs are sold from the event page. No new prices. |
| Account wallet: `whatsappCloudIncludedSends`, `whatsappCloudExtraSends`, `whatsappCloudSendsUsed` on `User` | `server/models/User.js` | One wallet per account, shared with legacy weddings. Purchases add to `whatsappCloudExtraSends`; event sends count in `whatsappCloudSendsUsed`. |
| Purchase record, `WhatsAppSendPackPurchase` (unique Paystack reference) | `server/models/WhatsAppSendPackPurchase.js` | Same record and the same `applyWhatsAppSendPackPurchase` crediting path. Gained an optional `workspaceId` so a purchase shows which event it was made from. |
| Paystack initialize, verify and signed webhook | `server/routes/authRoutes.js` | The existing webhook now routes event pack payments (`metadata.checkoutId`) to the event checkout handler before the legacy branch. Legacy wedding purchases are unchanged. |
| Cloud API sending (`sendInvitationTemplate`) | `server/utils/whatsappCloud.js` | The HTTP call was pulled out into `postCloudMessage`, which both legacy and events use. Legacy behaviour is unchanged (150 legacy WhatsApp tests pass). |
| Webhook for statuses and incoming replies | `server/routes/whatsappRoutes.js` | Statuses are matched to event sends first by message id, then the legacy lookup runs as before. Incoming "STOP" replies are recorded as opt-outs. |
| Phone normalisation (`normalizeWhatsAppPhoneNumber`) and phone hashing | `server/utils/whatsappCloud.js`, `whatsappCredits.js` | Every number is normalised and validated before a credit is reserved. Only a hash and the last four digits are stored on send records. |
| Plan entitlements and `featureAccess` | `server/utils/eventPlans.js`, `workspaceFeatures.js` | New `whatsappOneSend` flag: false for Classic and Plus, true for Pro. Checked on the server for every One-Send route. |

Events use the same approved template as weddings, `vowlink_invitation`. Its fixed text names no occasion, so each event's own wording goes in `invite_message` (section 4).

## 2. What was built

Server
- Models: `WhatsAppEventBatch`, `WhatsAppEventSend`, `WhatsAppPackCheckout`, `WhatsAppOptOut`. `WorkspaceInvitation` gained `whatsappCloud` status fields and `whatsappOptOutAt`.
- Service `server/services/eventWhatsApp.js`: overview, guest opt-out, batch creation, dispatch, provider status updates, reply opt-outs, pack checkout initialize, verify and webhook, stale-batch recovery.
- Transport `server/utils/eventWhatsAppTransport.js`: template payload, a deterministic simulator, and the live Cloud API transport.
- Routes under `/api/events/:id/whatsapp`: `GET /`, `POST /batches`, `GET /batches`, `GET /batches/:batchId`, `PUT /guests/:guestId/opt-out`, `POST /packs`, `POST /packs/:reference/verify`.

Client
- New page "WhatsApp invitations" (`client/src/pages/events/EventWhatsAppOneSend.jsx`, `oneSend.css`) in the Guests group of the event sidebar at `/events/:id/whatsapp`. It is locked with a Pro badge on Classic and Plus.

## 3. Credit model and how double spending is prevented

Ownership: credits belong to the account, not the event, so an organizer with several Pro events (or a legacy Pro wedding) has one balance. Every send is attributed to its event through `WhatsAppEventSend.workspaceId`, and pack purchases record the event they were bought from. Events-only accounts start at 0 credits: the schema default of 100 included sends counts only for legacy Pro wedding accounts (`tier: "pro"`), whose complimentary credits are preserved and can be spent on events.

The life of one send:

1. **Idempotency.** Each confirmation carries a client-generated key. `(workspaceId, idempotencyKey)` is unique, so a double click, a retried request or two tabs replay the first batch instead of creating a second.
2. **Guest claim.** Each guest is claimed with a conditional update that fails if the guest already has a pending, dispatching, accepted, sent, delivered, read or unconfirmed send. Two different batches cannot both claim the same guest.
3. **Reserve.** Credits for all claimed guests are reserved in one atomic update with the condition `used + n ≤ limit`. If the balance is short, nothing is reserved, the claims are released, and the request fails with 402 and "Nothing was sent or charged".
4. **Dispatch.** Each send moves `pending → dispatching → accepted | failed | unknown`, and its credit moves `reserved → consumed | refunded`.
   - Accepted by WhatsApp: the credit is consumed.
   - Rejected by WhatsApp (bad number, template error): the credit is refunded and the guest can be retried.
   - Timeout or network error with an unknown outcome: the send becomes **unconfirmed**. The credit stays on hold and the guest is **never resent automatically**, because the message may already be on the guest's phone.
5. **Delivery reports.** `sent`, `delivered` and `read` update the status. `failed` after acceptance (undelivered) refunds the credit (`consumed → refunded`) exactly once and lets the guest be retried.
6. **Recovery.** If the server stops mid-batch, the next read of that event marks a send left in `dispatching` as unconfirmed (it may have gone out) and resumes sends still `pending`.

Every state change is recorded on the send and batch documents (`creditState`, timestamps, `failureReason`), which together form the audit trail. The legacy `WhatsAppSendLedger` is untouched.

Isolation: every query is scoped by `userId` and `workspaceId`; another account gets 404 for the event, its batches and its checkouts (test E).

Packs bought from the event page:
- `POST /packs` creates a `WhatsAppPackCheckout` with a unique `vowlink-wa-<uuid>` reference and a signed `checkoutId` in the Paystack metadata.
- The credits are applied once by either the verify call or the webhook, whichever arrives first. Both go through the unique purchase reference, so the second becomes a no-op (test G). The amount, currency, email and signature are checked before anything is credited.

## 4. Message template

Events send the approved template `vowlink_invitation` (English, Marketing). No new Meta approval is needed. It is shared with weddings, so editing it in WhatsApp Manager affects both.

- Header: image (the event's photo when it is a public Cloudinary image, converted to JPEG, otherwise the VowLink logo)
- Body:
  > Hello {{guest_name}}, {{invite_message}}
  >
  > Tap the button below to view your personal invitation and RSVP.
- Footer: "Powered by VowLink"
- Button: "Visit Invitation", `https://vowlink.co/invite/{{1}}` (seen in WhatsApp Manager, see below)

`invite_message` is built by `inviteMessage` in `server/services/eventWhatsApp.js`, for example:
- Wedding: "you are specially invited to celebrate the wedding of Ada and Tobi on Saturday 2 July 2031 at 2:00 PM. Venue: Landmark Centre."
- Birthday: "you are specially invited to celebrate the birthday of Ada on ..."
- Other events: "you are specially invited to Lagos Product Summit, hosted by Synthetic Product Co on ..."

The button value is the guest's 48-character token. `client/src/utils/forwardEventInvite.js` forwards `/invite/<token>` to `/event-invite/<token>` before the app renders, so **the client must be deployed before live event sending is switched on**. Wedding slugs are not affected.

Link privacy: the token is removed from the address before analytics loads, link previews for event tokens are general and never call the wedding API, and pages opened from an invitation receive only the site name as referrer. The token is still part of the WhatsApp message, and the Edit template form shows Meta's click tracking ticked, so Meta can see the link. The site's host also sees the first request.

`npm run smoke:full` (client) opens a wedding link and an event link through `/invite/` on the compiled site.

The template does not mention replying STOP. STOP replies are still recorded as opt-outs.

Before live sending:
1. Button address: `https://vowlink.co/invite/` + `{{1}}`, seen on 17 December 2026 in the template's edit form, whose button text, body and footer match the approved `vowlink_invitation`. An earlier screenshot that day showed different button text and no footer. On 20 December 2026 one authorized live test message for an event reached the organizer's own phone, and they confirmed the image, wording and button text were right. The button's link was not opened, because it points to vowlink.co, where that local guest does not exist; open it once after deploying.
2. Confirm the phone number's messaging tier and quality rating can handle the batch sizes (One-Send caps a batch at 100 guests).
3. Confirm the status webhook subscription covers `messages`.
4. Deploy, then set `WHATSAPP_EVENT_TEMPLATE_APPROVED=true` in production.

## 5. Environment flags

| Variable | Effect |
| --- | --- |
| `NODE_ENV !== "production"` | Simulated, even if real WhatsApp credentials are present, unless a local live test is on (next row). |
| `WHATSAPP_LIVE_TEST`, `WHATSAPP_LIVE_TEST_NUMBERS` | Local only, ignored in production. With `WHATSAPP_LIVE_TEST=true` and a comma-separated list of numbers in `server/.env`, the local QA site sends real messages through the approved template, only to those numbers. Any other guest is refused and the credit returned. The QA site copies only `WHATSAPP_*` settings from `.env` and allows no outside address except graph.facebook.com. Delivery ticks stay at "accepted" locally because Meta cannot reach the local webhook, and the message button opens vowlink.co, where a local guest token does not exist. |
| `WHATSAPP_EVENT_TEMPLATE_APPROVED` | Production only. Until it is `true`, event One-Send returns 503 "not switched on yet", nothing is charged, and the page explains that manual sharing still works. |
| `WHATSAPP_EVENT_TEMPLATE_NAME`, `WHATSAPP_EVENT_TEMPLATE_LANGUAGE` | Optional overrides. Leave unset to use `vowlink_invitation` in `en`. |
| Existing `WHATSAPP_CLOUD_*` credentials, Paystack keys | Reused as they are; nothing new to configure. |

Production public-event publishing stays behind the existing feature flag, and One-Send requires a published invitation, so it is unavailable wherever publishing is off.

Simulated outcomes are chosen by the last four digits of the number, so a demo or test can produce each case on purpose:
- `0000`: WhatsApp rejects the message (credit refunded).
- `9999`: timeout (unconfirmed, credit held).
- `1111`: accepted, then undelivered (credit refunded).
- Anything else: sent, then delivered. Numbers ending in an even digit are also marked read.

## 6. Tests

- `server/integration/whatsapp-one-send-replica.test.cjs` (real MongoDB replica set), 10 tests:
  - A: five-guest send
  - B: duplicate requests and concurrent duplicates
  - C: insufficient credits
  - D: Classic and Plus blocked
  - E: cross-owner isolation
  - F: invalid numbers, opt-outs, empty list and partial failures
  - G: pack applied exactly once by verify and webhook
  - H: legacy balances and purchases unaffected
  - I: refresh persistence and stale-batch recovery
  - Default transport never live outside production
- `server/tests/event-whatsapp-transport.test.cjs`: template payload, simulator and live gating (9 tests).
- `client/src/pages/events/EventWhatsAppOneSend.test.jsx`: Pro lock, eligibility, insufficient credits, AlertDialog with consent and a single request on double click, server 402 popup, checkout return verified once, history details, opt-out (8 tests).

## 7. Known limitations

- An unconfirmed send keeps its credit on hold until someone checks with the guest. There is no self-serve "mark as not received" yet. That would need a support or reconciliation action.
- If WhatsApp's status webhook arrives before the server has saved the message id (a very small window), that one status is ignored. Later statuses for the same message still apply.
- Global opt-outs come from STOP replies and are matched by phone hash across all events. An organizer can also opt a guest out per event. There is no UI yet to review the global list.
- Batches are dispatched in-process, one message at a time. Very large batches would want a queue worker. The 100-guest cap keeps this safe for now.
- Paystack may add its processing fee at checkout. The page says so but does not show the exact fee.
