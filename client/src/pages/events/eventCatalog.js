// Client presentation for the server-owned event catalog (server/utils/eventContracts.js).
// The server decides which types exist; this only gives each one a name, icon and copy.
// Weddings and birthdays keep their own details; every other category uses `host`.
export const EVENT_CATALOG = {
  wedding: { label: 'Wedding', icon: 'lucide:heart', persona: 'wedding', group: 'Celebrations', blurb: 'A day to begin your next chapter.', eyebrow: 'A wedding celebration', schedule: 'Wedding day schedule', scheduleShort: 'Schedule', presets: ['Ceremony', 'Cocktail hour', 'Reception', 'First dance'] },
  birthday: { label: 'Birthday', icon: 'lucide:cake', persona: 'birthday', group: 'Celebrations', blurb: 'For you, or someone worth celebrating.', eyebrow: 'A birthday celebration', schedule: 'Party program', scheduleShort: 'Program', presets: ['Guests arrive', 'Cake and candles', 'Games and music', 'Dinner'] },
  anniversary: { label: 'Anniversary', icon: 'lucide:gem', persona: 'wedding', group: 'Celebrations', blurb: 'Years together, worth raising a glass to.', eyebrow: 'An anniversary celebration', honoree: 'Celebrating (optional)', honoreeHint: 'e.g. Ada & Tobi', presets: ['Guests arrive', 'Toasts', 'Dinner', 'Dancing'] },
  graduation: { label: 'Graduation', icon: 'lucide:graduation-cap', persona: 'birthday', group: 'Celebrations', blurb: 'Mark the milestone with the people who helped.', eyebrow: 'A graduation celebration', honoree: 'Graduate (optional)', presets: ['Guests arrive', 'Speeches', 'Photos', 'Reception'] },
  party: { label: 'Party', icon: 'lucide:party-popper', persona: 'birthday', group: 'Celebrations', blurb: 'Any reason to gather and celebrate.', eyebrow: 'You’re invited to a party', presets: ['Guests arrive', 'Music', 'Food and drinks', 'Dancing'] },
  dinner: { label: 'Private dinner', icon: 'lucide:utensils-crossed', persona: 'wedding', group: 'Gatherings', blurb: 'An intimate table for invited guests.', eyebrow: 'You’re invited to dinner', presets: ['Arrival drinks', 'Dinner is served', 'Dessert', 'Farewell'] },
  social: { label: 'Social gathering', icon: 'lucide:users', persona: 'birthday', group: 'Gatherings', blurb: 'Meetups, hangouts and get-togethers.', eyebrow: 'You’re invited', presets: ['Arrival', 'Welcome', 'Activities', 'Close'] },
  community: { label: 'Community event', icon: 'lucide:handshake', persona: 'occasion', group: 'Gatherings', blurb: 'Bring your neighbourhood or group together.', eyebrow: 'A community event', presets: ['Registration', 'Welcome', 'Main activity', 'Closing'] },
  religious: { label: 'Religious gathering', icon: 'lucide:sparkles', persona: 'occasion', group: 'Gatherings', blurb: 'Services, thanksgivings and dedications.', eyebrow: 'You’re invited to join us', honoree: 'In honour of (optional)', presets: ['Arrival', 'Service', 'Fellowship', 'Reception'] },
  corporate: { label: 'Corporate event', icon: 'lucide:briefcase', persona: 'occasion', group: 'Professional', blurb: 'Launches, dinners and team occasions.', eyebrow: 'You’re invited', hostHint: 'Company or team name', presets: ['Registration', 'Welcome remarks', 'Main session', 'Networking'] },
  conference: { label: 'Conference', icon: 'lucide:presentation', persona: 'occasion', group: 'Professional', blurb: 'Multi-session events with speakers.', eyebrow: 'Join us at', hostHint: 'Organising company or body', schedule: 'Agenda', scheduleShort: 'Agenda', presets: ['Registration', 'Opening keynote', 'Panel session', 'Closing remarks'] },
  seminar: { label: 'Seminar or workshop', icon: 'lucide:book-open', persona: 'occasion', group: 'Professional', blurb: 'Teach, train or share knowledge.', eyebrow: 'Join us for', schedule: 'Agenda', scheduleShort: 'Agenda', presets: ['Arrival', 'Session one', 'Break', 'Q&A'] },
  custom: { label: 'Custom event', icon: 'lucide:pencil-ruler', persona: 'occasion', group: 'Something else', blurb: 'Name your own kind of occasion.', eyebrow: 'You’re invited', presets: ['Arrival', 'Welcome', 'Main event', 'Close'] },
}
const fallback = { label: 'Event', icon: 'lucide:calendar-heart', persona: 'occasion', group: 'Something else', blurb: '', eyebrow: 'You’re invited', presets: ['Arrival', 'Welcome', 'Main event', 'Close'] }
export const GROUPS = ['Celebrations', 'Gatherings', 'Professional', 'Something else']
export const eventMeta = type => EVENT_CATALOG[type] || fallback
export const detailKey = type => (type === 'wedding' || type === 'birthday' ? type : 'host')
// A custom event shows the category its organiser named.
export const typeLabel = event => typeof event === 'string' ? eventMeta(event).label
  : event?.type === 'custom' && event.host?.customCategory ? event.host.customCategory : eventMeta(event?.type).label
export const persona = type => eventMeta(type).persona
export const scheduleTitle = type => eventMeta(type).schedule || 'Schedule'
export const scheduleShort = type => eventMeta(type).scheduleShort || 'Schedule'
export const FORMATS = [
  { value: 'physical', label: 'In person', icon: 'lucide:map-pin', blurb: 'Guests come to a venue.' },
  { value: 'virtual', label: 'Online', icon: 'lucide:video', blurb: 'Guests join with a link.' },
  { value: 'hybrid', label: 'Hybrid', icon: 'lucide:radio-tower', blurb: 'At a venue and online.' },
]
export const formatOf = shared => shared?.format || 'physical'
