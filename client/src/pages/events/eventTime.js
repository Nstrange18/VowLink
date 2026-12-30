// "18:30" -> "6:30 PM". Same 12-hour presentation as the legacy wedding timeline.
export function formatEventTime(value) {
  const match = /^(\d{2}):(\d{2})$/.exec(value || '')
  if (!match) return value || ''
  const hour = Number(match[1])
  return `${hour % 12 === 0 ? 12 : hour % 12}:${match[2]} ${hour >= 12 ? 'PM' : 'AM'}`
}

// The exact moment an event starts, from its own date, time and timezone.
export function startInstant({ eventDate, startTime, timezone }) {
  if (!eventDate || !startTime || !timezone) return undefined
  const wall = Date.parse(`${eventDate}T${startTime}:00Z`)
  if (!Number.isFinite(wall)) return undefined
  try {
    const format = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    const offset = at => { const p = Object.fromEntries(format.formatToParts(at).map(part => [part.type, part.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - at }
    // Twice, so a clock change between the guess and the answer is respected.
    return new Date(wall - offset(wall - offset(wall))).toISOString()
  } catch { return undefined }
}
