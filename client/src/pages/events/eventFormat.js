// Presentation helpers shared by the studio, portfolio and guest pages.
// eventDate is a calendar date (YYYY-MM-DD) in the event's own timezone.
const asDate = (eventDate) => new Date(`${eventDate}T12:00:00Z`)
export const formatEventDate = (eventDate, style = 'long') => eventDate
  ? new Intl.DateTimeFormat(undefined, { dateStyle: style, timeZone: 'UTC' }).format(asDate(eventDate)) : 'Date to be decided'
export const formatWeekday = (eventDate) => eventDate ? new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' }).format(asDate(eventDate)) : ''
export function daysUntil(eventDate) {
  if (!eventDate) return null
  const today = new Date(); const start = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  return Math.round((asDate(eventDate).getTime() - 12 * 3600 * 1000 - start) / 86400000)
}
export const countdownLabel = (days) => days === null ? '' : days > 1 ? 'days to go' : days === 1 ? 'day to go' : days === 0 ? 'today' : 'days since'
// "Europe/London" -> "London"; keeps the region readable without raw IANA ids.
export const timezoneCity = (timezone) => (timezone || '').split('/').pop().replace(/_/g, ' ')
const venueLabel = (shared) => shared?.locationState === 'to_be_announced' ? 'Venue to be announced' : shared?.locationName || 'Venue to be announced'
export const placeLabel = (shared) => shared?.format === 'virtual' ? 'Online event' : shared?.format === 'hybrid' ? `${venueLabel(shared)} · and online` : venueLabel(shared)
// Who the event is about: the couple, the birthday honoree, or (for every other
// category) the person celebrated if given, otherwise the host.
export const eventNames = (event) => event.type === 'wedding'
  ? [event.wedding?.partner1Name, event.wedding?.partner2Name].filter(Boolean)
  : event.type === 'birthday' ? [event.birthday?.honoreeName].filter(Boolean)
    : [event.host?.honoreeName || event.host?.hostName].filter(Boolean)
// Who is hosting, where that differs from the people named above.
export const hostName = (event) => event.type === 'birthday' ? event.birthday?.organizerName || ''
  : event.type === 'wedding' ? '' : event.host?.honoreeName ? event.host?.hostName || '' : ''
export const initials = (event) => eventNames(event).map(name => name.trim()[0]).join(event.type === 'wedding' ? ' & ' : '') || '·'
