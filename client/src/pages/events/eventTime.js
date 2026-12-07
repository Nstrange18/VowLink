// "18:30" -> "6:30 PM". Same 12-hour presentation as the legacy wedding timeline.
export function formatEventTime(value) {
  const match = /^(\d{2}):(\d{2})$/.exec(value || '')
  if (!match) return value || ''
  const hour = Number(match[1])
  return `${hour % 12 === 0 ? 12 : hour % 12}:${match[2]} ${hour >= 12 ? 'PM' : 'AM'}`
}
