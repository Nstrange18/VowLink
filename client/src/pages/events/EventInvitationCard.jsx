import { getTemplateLayout, getBlockStyles } from '../../utils/templateLayouts'
import FrameBorder from '../../components/invitation/FrameBorder'
import ThemeOrnaments from '../../components/invitation/ThemeOrnaments'
import { formatEventDate, formatWeekday, timezoneCity, placeLabel, eventNames, hostName } from './eventFormat'
import { formatEventTime } from './eventTime'
import { eventMeta, persona, typeLabel } from './eventCatalog'
import InvitationMotif, { SummitField } from './InvitationMotif'
import './invitationDesigns.css'

// Template registry: the builder lists these, so adding a template is one entry
// here plus its styles. Server-side validation still decides which are allowed.
// `fits` lists the event types a template is suggested for; `preset` is applied
// when it is chosen and can then be changed freely.
export const INVITATION_TEMPLATES = [
  { id: 'minimalist', name: 'Minimalist', note: 'Clean lines, generous space', fits: ['all'], preset: { font: 'classic', layout: 'centered', imagery: 'motif', tone: 'light' } },
  { id: 'floral', name: 'Floral', note: 'Soft botanical corners', fits: ['wedding', 'anniversary', 'birthday', 'dinner', 'social'], preset: { font: 'classic', layout: 'centered', imagery: 'motif', tone: 'light' } },
  { id: 'atelier', name: 'Atelier', note: 'Midnight navy and gold leaf', fits: ['wedding', 'anniversary', 'dinner', 'corporate', 'conference'], preset: { accent: '#96702e', font: 'editorial', layout: 'centered', imagery: 'motif', tone: 'dark' } },
  { id: 'summit', name: 'Summit', note: 'Confident type for professional events', fits: ['conference', 'seminar', 'corporate', 'community'], preset: { font: 'modern', layout: 'left', imagery: 'geometric', tone: 'light' } },
  { id: 'laurel', name: 'Laurel', note: 'A wreath for milestones and honours', fits: ['graduation', 'anniversary', 'corporate', 'seminar'], preset: { font: 'classic', layout: 'centered', imagery: 'motif', tone: 'light' } },
  { id: 'sanctuary', name: 'Sanctuary', note: 'A calm arch for services and blessings', fits: ['religious', 'wedding', 'community', 'dinner'], preset: { font: 'classic', layout: 'centered', imagery: 'motif', tone: 'light' } },
  { id: 'confetti', name: 'Confetti', note: 'Bright and playful for parties', fits: ['birthday', 'party', 'social', 'graduation'], preset: { font: 'script', layout: 'centered', imagery: 'confetti', tone: 'light' } },
  { id: 'blank', name: 'Start blank', note: 'A plain card you style yourself', fits: ['all'], preset: { font: 'modern', layout: 'centered', imagery: 'none', tone: 'light' } },
]
export const templateFits = (template, type) => template.fits.includes('all') || template.fits.includes(type)
export const templateName = id => INVITATION_TEMPLATES.find(template => template.id === id)?.name || 'Minimalist'
const DESIGN = { font: 'classic', layout: 'centered', imagery: 'motif', tone: 'light', showDescription: true, template: 'minimalist' }

// One card for the builder preview, the guest view and registration, so what
// the organizer designs is exactly what guests see.
export default function EventInvitationCard({ event, settings, guest, lifecycle, children }) {
  const design = { ...DESIGN, ...settings }
  const layout = getTemplateLayout(design.template)
  // Minimalist and Floral keep the original block styles; the others are set in CSS.
  const block = name => (['minimalist', 'floral'].includes(design.template) ? getBlockStyles(name, layout, design.layout === 'centered' ? 'center' : 'left', design.layout !== 'centered', 'invite') : undefined)
  const wedding = event.type === 'wedding'
  // The original two templates keep their exact ornaments.
  const classic = ['minimalist', 'floral'].includes(design.template) && design.imagery === 'motif'
  // Events with no one being celebrated (a meetup, a conference) lead with the
  // event name; the host moves to the line below instead of taking the headline.
  const leadTitle = !wedding && event.type !== 'birthday' && !event.host?.honoreeName && Boolean(event.shared.title)
  const greeting = guest.greeting || `Dear ${guest.guestName},`
  // The organizer's own photo or artwork. no-referrer keeps guest links out of image requests.
  const photo = design.photo?.url ? <figure className={`card-photo is-${design.photoPlacement === 'portrait' ? 'portrait' : 'banner'}`}><img src={design.photo.url} alt="" referrerPolicy="no-referrer" decoding="async" /></figure> : null
  return <article className={`event-invitation-card event-template-${design.template} persona-${persona(event.type)} font-${design.font} layout-${design.layout} tone-${design.tone} imagery-${design.imagery}${photo ? ` has-photo photo-${design.photoPlacement === 'portrait' ? 'portrait' : 'banner'}` : ''}`} style={{ '--invitation-accent': design.accent }}>
    {classic && <FrameBorder frameBorder={layout.frameBorder || 'minimalist'} />}
    {classic && (wedding ? <ThemeOrnaments theme={design.template} pri={design.accent} sec={design.accent} ter={design.accent} isFreeUser /> : <div className="card-confetti" aria-hidden="true" />)}
    {design.template === 'summit' && ['motif', 'geometric'].includes(design.imagery) ? <SummitField /> : !classic && <InvitationMotif template={design.template} imagery={design.imagery} />}
    <div className="event-invitation-content">
      <header className="card-head">
        {design.photoPlacement !== 'portrait' && photo}
        <p className="event-eyebrow">{event.type === 'custom' ? `You’re invited · ${typeLabel(event)}` : eventMeta(event.type).eyebrow}</p>
        {design.photoPlacement === 'portrait' && photo}
        {design.template === 'laurel' && design.imagery === 'motif' && !(photo && design.photoPlacement === 'portrait') && <InvitationMotif template="laurel-crest" imagery="motif" />}
        <h2 className="card-names" style={block('coupleNames')}>{wedding
          ? <>{event.wedding.partner1Name}<span className="card-amp" aria-hidden="true">&amp;</span><span className="sr-only"> and </span>{event.wedding.partner2Name}</>
          : leadTitle ? event.shared.title : eventNames(event)[0]}</h2>
        {leadTitle ? event.host?.hostName && <p className="event-invitation-title">Hosted by {event.host.hostName}</p> : <p className="event-invitation-title">{event.shared.title}</p>}
        {design.showDescription && event.shared.description && <p className="card-description">{event.shared.description}</p>}
      </header>
      <div className="card-body">
        <hr />
        <p className="card-greeting">{greeting}</p>
        <p className="event-invitation-message">{design.message}</p>
        {guest.customMessage && <p className="card-note">{guest.customMessage}</p>}
        {lifecycle?.dateToBeAnnounced ? <p className="card-date">Postponed<br /><span className="card-time">New date to be announced</span></p> : <p className="card-date">{formatWeekday(event.shared.eventDate)}<br />{formatEventDate(event.shared.eventDate)}{event.shared.startTime && <><br /><span className="card-time">{formatEventTime(event.shared.startTime)}</span></>}</p>}
        <p className="event-muted">{timezoneCity(event.shared.timezone)} time</p>
        <p className="card-place">{placeLabel(event.shared)}</p>
        {event.shared.locationState === 'specified' && event.shared.locationAddress && <p className="event-muted">{event.shared.locationAddress}</p>}
        {event.shared.format && event.shared.format !== 'physical' && <p className="event-muted">{event.shared.format === 'virtual' ? 'Join online' : 'Also streaming online'} · link shared with invited guests</p>}
        {hostName(event) && <p className="event-muted">Hosted by {hostName(event)}</p>}
        {children}
      </div>
    </div>
  </article>
}
