// Words and facts for the public landing page. Plan facts here must match the
// server (server/utils/planPricing.js and server/utils/eventPlans.js); the
// landing test fails if they drift apart.

export const PLANS = [
  {
    tier: 'free', name: 'Classic', price: 1500, people: 20, gallery: 3,
    blurb: 'For an intimate gathering.',
    adds: ['Up to 20 people', '3 gallery photos'],
  },
  {
    tier: 'plus', name: 'Plus', price: 2000, people: 100, gallery: 10,
    blurb: 'For most celebrations and gatherings.',
    adds: ['Up to 100 people', '10 gallery photos', 'Background music', 'Organizer check-in with guest search', 'Manual check-in and undo', 'Ushers scan passes with a PIN'],
  },
  {
    tier: 'pro', name: 'Pro', price: 5000, people: 500, gallery: 25,
    blurb: 'For large events with a team at the door.',
    adds: ['Up to 500 people', '25 gallery photos', 'Everything in Plus', 'Ushers can search the guest list', 'Seating plan and tables', 'WhatsApp One-Send: VowLink sends your invitations for you (credits sold separately)'],
  },
]

export const EVERY_PLAN = [
  'All 88 invitation designs',
  'Colours, lettering, photos and your own artwork',
  'Envelope and digital openings',
  'Personal guest links and RSVP',
  'Guest CSV import and export',
  'Manual WhatsApp sharing from your own WhatsApp',
]

export const OCCASIONS = [
  ['lucide:heart', 'Weddings'], ['lucide:cake', 'Birthdays'], ['lucide:gem', 'Anniversaries'],
  ['lucide:graduation-cap', 'Graduations'], ['lucide:party-popper', 'Parties'], ['lucide:utensils-crossed', 'Private dinners'],
  ['lucide:users', 'Social gatherings'], ['lucide:handshake', 'Community events'], ['lucide:sparkles', 'Religious gatherings'],
  ['lucide:briefcase', 'Corporate events'], ['lucide:presentation', 'Conferences'], ['lucide:book-open', 'Seminars and workshops'],
  ['lucide:pencil-ruler', 'Anything you name'],
]

// Real designs from the library, captured with sample details (public/landing/designs).
export const DESIGNS = [
  ['modern-romance', 'Modern Romance', 'Wedding'],
  ['golden-hour', 'Golden Hour', 'Birthday'],
  ['keynote', 'Keynote', 'Conference'],
  ['royal-heritage', 'Royal Heritage', 'Private dinner'],
  ['cap-toss', 'Cap Toss', 'Graduation'],
  ['mirror-ball', 'Mirror Ball', 'Party'],
  ['adire-indigo', 'Adire Indigo', 'Thanksgiving'],
  ['starlit', 'Starlit', 'Wedding'],
  ['neon-grid', 'Neon Grid', 'Tech meetup'],
  ['ticket', 'Ticket Stub', 'Party'],
  ['heritage-patterns', 'Heritage Patterns', 'Thanksgiving'],
  ['deco-fan', 'Deco Fan', 'Dinner'],
  ['pressed-botanical', 'Pressed Botanical', 'Wedding'],
  ['original-royal-navy-gold-frame', 'Royal Navy Gold Frame', 'Wedding'],
]
export const designImage = id => `/landing/designs/${id}.webp`

export const FAQ = [
  ['Is VowLink only for weddings?', 'No. VowLink began with weddings and now works for birthdays, graduations, dinners, conferences, church and community events, and any occasion you name. Every design works for every kind of event.'],
  ['Do my guests need an app?', 'No. Each guest gets a personal link that opens in their phone’s browser, where they see the invitation and reply.'],
  ['What counts towards my guest limit?', 'People, not links. A guest coming with two others counts as three. Imports and new guests that would go over your plan’s limit are stopped before anything is saved, and you can upgrade at any time.'],
  ['How do I pay?', 'Once per event, in Naira, through Paystack. Upgrading later only costs the difference between the two plans.'],
  ['How does WhatsApp sharing work?', 'On every plan, VowLink prepares personalised invitation messages and links that you share through your own WhatsApp.'],
  ['What is WhatsApp One-Send?', 'With Pro and purchased WhatsApp credits, One-Send delivers personalised invitations to the guests you select directly from VowLink’s official WhatsApp Business number, so you don’t have to message each guest yourself.'],
  ['I already have a wedding on VowLink. What changes?', 'Nothing you need to do. Your wedding dashboard, guest links and published invitations stay exactly as they are.'],
]
