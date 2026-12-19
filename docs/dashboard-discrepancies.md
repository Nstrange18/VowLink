# Other differences between the two dashboards

19 December 2026. Report only: none of these were changed. Each needs your approval before
any work starts. Ordered by how much each one undermines "one VowLink experience".

## Worth fixing first

1. **Background music (original only).** Couples can add a soundtrack (Spotify or a direct
   file) that starts when the guest opens the invitation, never on load. Events have no music.
   Bringing it over would need the same "starts on the guest's tap" rule.
2. **Gift payments.** Original weddings take honeymoon-fund contributions through Paystack
   (`/auth/registry/verify`). Events show bank details only (`giftPayments` is off). This is
   live money movement, so it needs a separate decision and review.
3. **Countdown, map directions and wedding-day banner (original only).** The original guest
   page has a live countdown, a "choose your maps app" picker for the venue, and a "Happy
   wedding day" banner with particles on the day. Events show the date, venue and a schedule.
4. **Guest-side light/dark toggle (original only).** Guests can switch the original page
   between light and dark; event pages follow the design.
5. **Plan limits shape.** Until a launch date is set for unified limits (D3), an original
   Classic still means 1 link, while an event Classic means 20 people. Choosing
   `UNIFIED_PLAN_LIMITS_FROM` closes this for new purchases.

## Worth aligning later

6. **AI help (original only).** AI invitation wording and AI-generated backgrounds use account
   credits. Events have neither.
7. **Wedding details only the original has.** Dress code, colours of the day (shown as chips),
   plus-one policy, "kids allowed", and a separate reception venue. Events have
   a description and one venue.
8. **Share message.** Original weddings set a custom WhatsApp share message; events use a
   fixed message per guest link.
9. **Bulk WhatsApp.** Original Pro uses bulk Cloud sends with 100 complimentary sends; events
   use One-Send with purchased credits (kept separate on 18 December, D1).

## Things events have that original weddings do not

10. Postpone, cancel and archive with guest notices; retention and clean-up after the event.
11. Open registration links with capacity.
12. CSV guest import with checks (originals have bulk create for Plus and Pro).
13. Time zones, online and hybrid events, and more than one event per account.
14. Wish moderation, and plans bought per event.

## A security note found while comparing

15. **Editing an original invitation link accepts any field.** `PUT /api/invitations/:id` checks
   the link belongs to the couple, then saves the request body as it is. A couple's own
   browser could change fields it should not, such as the check-in token or RSVP state.
   It only affects that couple's own links, and nothing suggests it has been misused. It
   should get an allow-list of editable fields. Not changed here, because it is outside this
   task.
