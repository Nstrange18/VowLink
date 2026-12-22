// A real choice instead of grey example text: the field is empty until the
// organizer picks a timezone, and says plainly that setup needs one.
const COMMON = ['Africa/Lagos', 'Africa/Accra', 'Africa/Nairobi', 'Africa/Johannesburg', 'Africa/Cairo', 'Europe/London', 'Europe/Paris',
  'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'America/Toronto', 'Asia/Dubai', 'Asia/Kolkata',
  'Asia/Singapore', 'Australia/Sydney', 'UTC']

const allZones = () => {
  try { return typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [] } catch { return [] }
}
const label = (zone) => zone === 'UTC' ? 'UTC' : `${zone.split('/').pop().replace(/_/g, ' ')} (${zone})`

export default function EventTimezoneSelect({ defaultValue = '', invalid }) {
  const others = allZones().filter(zone => !COMMON.includes(zone))
  const known = !defaultValue || COMMON.includes(defaultValue) || others.includes(defaultValue)
  return <div className="event-field-stack">
    <label>Timezone<select name="timezone" defaultValue={defaultValue} aria-invalid={invalid} aria-describedby="event-timezone-hint">
      <option value="">Choose a timezone</option>
      {!known && <option value={defaultValue}>{label(defaultValue)}</option>}
      <optgroup label="Common">{COMMON.map(zone => <option key={zone} value={zone}>{label(zone)}</option>)}</optgroup>
      {others.length > 0 && <optgroup label="All timezones">{others.map(zone => <option key={zone} value={zone}>{label(zone)}</option>)}</optgroup>}
    </select></label>
    <p id="event-timezone-hint" className="event-muted event-field-hint">Required to complete setup. Event times are shown in this timezone.</p>
  </div>
}
