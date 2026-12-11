import { getTemplateLayout, getBlockStyles } from '../../utils/templateLayouts'
import FrameBorder from '../../components/invitation/FrameBorder'
import ThemeOrnaments from '../../components/invitation/ThemeOrnaments'
import { formatEventDate, formatWeekday, timezoneCity, placeLabel, eventNames, hostName } from './eventFormat'
import { eventMeta, persona, typeLabel } from './eventCatalog'

// Template registry: the builder lists these, so adding a template is one entry
// here plus its styles. Server-side validation still decides which are allowed.
export const INVITATION_TEMPLATES = [
  { id: 'minimalist', name: 'Minimalist', note: 'Clean lines, generous space' },
  { id: 'floral', name: 'Floral', note: 'Soft botanical corners' },
]

// One card for the builder preview and the guest view, so what the organizer
// designs is exactly what guests see.
export default function EventInvitationCard({ event, settings, guest, children }) {
  const layout = getTemplateLayout(settings.template)
  const block = name => getBlockStyles(name, layout, 'center', false, 'invite')
  const wedding = event.type === 'wedding'
  return <article className={`event-invitation-card event-template-${settings.template} persona-${persona(event.type)}`} style={{ '--invitation-accent': settings.accent }}>
    <FrameBorder frameBorder={layout.frameBorder || 'minimalist'} />
    {wedding ? <ThemeOrnaments theme={settings.template} pri={settings.accent} sec={settings.accent} ter={settings.accent} isFreeUser /> : <div className="card-confetti" aria-hidden="true" />}
    <div className="event-invitation-content">
      <p className="event-eyebrow">{event.type === 'custom' ? `You’re invited · ${typeLabel(event)}` : eventMeta(event.type).eyebrow}</p>
      <h2 className="card-names" style={block('coupleNames')}>{wedding
        ? <>{event.wedding.partner1Name}<span className="card-amp" aria-hidden="true">&amp;</span><span className="sr-only"> and </span>{event.wedding.partner2Name}</>
        : eventNames(event)[0]}</h2>
      <p className="event-invitation-title">{event.shared.title}</p>
      <hr />
      <p>Dear {guest.guestName},</p>
      <p className="event-invitation-message">{settings.message}</p>
      <p className="card-date">{formatWeekday(event.shared.eventDate)}<br />{formatEventDate(event.shared.eventDate)}</p>
      <p className="event-muted">{timezoneCity(event.shared.timezone)} time</p>
      <p className="card-place">{placeLabel(event.shared)}</p>
      {event.shared.locationState === 'specified' && event.shared.locationAddress && <p className="event-muted">{event.shared.locationAddress}</p>}
      {event.shared.format && event.shared.format !== 'physical' && <p className="event-muted">{event.shared.format === 'virtual' ? 'Join online' : 'Also streaming online'} · link shared with invited guests</p>}
      {hostName(event) && <p className="event-muted">Hosted by {hostName(event)}</p>}
      {children}
    </div>
  </article>
}
