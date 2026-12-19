import { useState } from 'react'
import { Icon } from '@iconify/react'
import MapSelector from '../../components/invitation/MapSelector'
import { daysUntil, formatEventDate, formatWeekday, timezoneCity, placeLabel } from './eventFormat'
import { formatEventTime, startInstant } from './eventTime'
import useCountdown from '../../hooks/useCountdown'

// A calendar file for the guest's own calendar app. Built in the browser, so
// nothing about the guest is sent anywhere.
function calendarFile(event) {
  const s = event.shared
  const date = s.eventDate.replace(/-/g, '')
  const esc = value => String(value || '').replace(/[\\,;]/g, m => `\\${m}`).replace(/\n/g, '\\n')
  let when
  if (s.startTime) when = [`DTSTART;TZID=${s.timezone}:${date}T${s.startTime.replace(':', '')}00`, 'DURATION:PT3H']
  else {
    const next = new Date(`${s.eventDate}T12:00:00Z`); next.setUTCDate(next.getUTCDate() + 1)
    when = [`DTSTART;VALUE=DATE:${date}`, `DTEND;VALUE=DATE:${next.toISOString().slice(0, 10).replace(/-/g, '')}`]
  }
  const where = s.format === 'virtual' ? 'Online' : [s.locationName, s.locationAddress].filter(Boolean).join(', ')
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VowLink//Invitation//EN', 'BEGIN:VEVENT', `UID:${date}-${esc(s.title).slice(0, 40).replace(/\s+/g, '-')}@vowlink`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`, ...when, `SUMMARY:${esc(s.title)}`, where && `LOCATION:${esc(where)}`, 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n')
}

function addToCalendar(event) {
  const url = URL.createObjectURL(new Blob([calendarFile(event)], { type: 'text/calendar' }))
  const link = document.createElement('a')
  link.href = url; link.download = `${event.shared.title.replace(/[^\w ]+/g, '').trim() || 'event'}.ics`
  document.body.appendChild(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// Days always; hours, minutes and seconds once the organizer has set a start time.
function Countdown({ event, days }) {
  const left = useCountdown(days > 0 ? startInstant(event.shared) : undefined)
  if (days === 0) return <p className="invite-countdown is-today"><strong>Today</strong></p>
  if (!left) return <p className="invite-countdown"><strong>{days}</strong><span>{days === 1 ? 'day to go' : 'days to go'}</span></p>
  return <div className="invite-countdown is-live" role="img" aria-label={`${left.days} days and ${left.hours} hours to go`}>{[['days', left.days], ['hours', left.hours], ['minutes', left.minutes], ['seconds', left.seconds]].map(([label, value]) => <span key={label} className="countdown-unit"><strong key={value}>{String(value).padStart(2, '0')}</strong><small>{label}</small></span>)}</div>
}

// The essentials beside the card: when, where, and the guest's own reply.
export default function InviteGlance({ data, onRsvp }) {
  const { event, lifecycle, response, closed } = data
  const s = event.shared
  const tba = lifecycle?.dateToBeAnnounced || !s.eventDate
  const cancelled = lifecycle?.state === 'cancelled'
  const days = tba ? null : daysUntil(s.eventDate)
  const physical = s.format !== 'virtual' && s.locationState === 'specified' && (s.locationAddress || s.locationName)
  // Directions open the same map picker as the original wedding page (Google Maps, Apple Maps or Waze).
  const place = physical ? { label: s.locationName || s.locationAddress, query: [s.locationName, s.locationAddress].filter(Boolean).join(', ') } : null
  const [mapFor, setMapFor] = useState(null)
  return <section className="invite-glance" aria-label="At a glance">
    {!tba && !cancelled && days !== null && days >= 0 && <Countdown event={event} days={days} />}
    <div className="invite-glance-grid">
      <article className="invite-glance-card">
        <span className="invite-glance-icon" aria-hidden="true"><Icon icon="lucide:calendar-days" /></span>
        <h3>When</h3>
        {tba ? <p>New date to be announced</p> : <><p>{formatWeekday(s.eventDate)}, {formatEventDate(s.eventDate)}</p>
          <small>{s.startTime ? `${formatEventTime(s.startTime)} · ` : ''}{timezoneCity(s.timezone)} time</small>
          {!cancelled && days !== null && days >= 0 && <button type="button" className="invite-glance-link" onClick={() => addToCalendar(event)}><Icon icon="lucide:calendar-plus" aria-hidden="true" />Add to calendar</button>}</>}
      </article>
      <article className="invite-glance-card">
        <span className="invite-glance-icon" aria-hidden="true"><Icon icon={s.format === 'virtual' ? 'lucide:video' : 'lucide:map-pin'} /></span>
        <h3>Where</h3>
        <p>{placeLabel(s)}</p>
        {s.locationState === 'specified' && s.locationAddress && <small>{s.locationAddress}</small>}
        {place && <button type="button" className="invite-glance-link" onClick={() => setMapFor(place)}><Icon icon="lucide:navigation" aria-hidden="true" />Get directions</button>}
      </article>
      <article className="invite-glance-card">
        <span className="invite-glance-icon" aria-hidden="true"><Icon icon={response ? (response.attending === 'Yes' ? 'lucide:circle-check' : 'lucide:circle-minus') : 'lucide:mail-open'} /></span>
        <h3>Your reply</h3>
        <p>{response ? (response.attending === 'Yes' ? `Attending · ${response.numberOfGuests} ${response.numberOfGuests === 1 ? 'person' : 'people'}` : 'Unable to attend') : 'Not answered yet'}</p>
        <small>Up to {data.guest.allowedGuests} {data.guest.allowedGuests === 1 ? 'person' : 'people'} on this invitation</small>
        {!closed && <button type="button" className="invite-glance-link" onClick={onRsvp}><Icon icon="lucide:pencil-line" aria-hidden="true" />{response ? 'Change reply' : 'Reply now'}</button>}
      </article>
    </div>
    {mapFor && <MapSelector mapSelectAddress={mapFor} setMapSelectAddress={setMapFor} />}
  </section>
}
