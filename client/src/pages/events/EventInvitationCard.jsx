import { useState } from 'react'
import { formatEventDate, formatWeekday, timezoneCity, placeLabel, eventNames, hostName } from './eventFormat'
import { formatEventTime } from './eventTime'
import { eventMeta, persona, typeLabel } from './eventCatalog'
import InvitationMotif, { SummitField } from './InvitationMotif'
import { templateOf } from './invitationTemplates'
import InvitationFront from './InvitationFront'
import ClassicArtwork, { LaurelCrest, classicNameStyle, usesClassicArtwork } from './ClassicArtwork'
import './invitationDesigns.css'

const DESIGN = { font: 'classic', layout: 'centered', imagery: 'motif', tone: 'light', showDescription: true, template: 'minimalist' }

// A picture that cannot load is left out instead of showing a broken frame.
function CardPhoto({ url, placement }) {
  const [broken, setBroken] = useState(false)
  return broken ? null : <figure className={`card-photo is-${placement}`}><img src={url} alt="" referrerPolicy="no-referrer" decoding="async" data-no-fallback onError={() => setBroken(true)} /></figure>
}

// Under a design's face: the words for this guest, and the reply. Artwork also repeats the
// event facts as text here, because nobody can be expected to read them out of a picture.
function CardDetails({ event, design, guest, lifecycle, poster, children }) {
  const { shared } = event
  return <div className="card-body">
    {design.template === 'artwork' && design.photo?.url && <div className="d-facts"><h2 className="card-names">{event.type === 'wedding' ? eventNames(event).join(' & ') : shared.title}</h2>
      <p className="card-date">{lifecycle?.dateToBeAnnounced ? 'New date to be announced' : <>{formatWeekday(shared.eventDate)} {formatEventDate(shared.eventDate)}{shared.startTime && `, ${formatEventTime(shared.startTime)}`}</>}</p>
      <p className="card-place">{placeLabel(shared)}{shared.locationState === 'specified' && shared.locationAddress && `, ${shared.locationAddress}`}</p></div>}
    {!poster && <>
      <p className="card-greeting">{guest.greeting || `Dear ${guest.guestName},`}</p>
      <p className="event-invitation-message">{design.message}</p>
      {guest.customMessage && <p className="card-note">{guest.customMessage}</p>}
      {design.showDescription && shared.description && <p className="card-description">{shared.description}</p>}
      <div className="d-meta event-muted">{shared.startTime && <p>{formatEventTime(shared.startTime)}{shared.timezone && `, ${timezoneCity(shared.timezone)} time`}</p>}
        {shared.format && shared.format !== 'physical' && <p>{shared.format === 'virtual' ? 'Join online' : 'Also streaming online'} · link shared with invited guests</p>}
        {hostName(event) && <p>Hosted by {hostName(event)}</p>}</div>
      {children}</>}
  </div>
}

// One card for the builder preview, the guest view and registration, so what
// the organizer designs is exactly what guests see.
// `poster` shows only what is the same for everyone (no guest name, note or reply), for
// the gallery and the downloaded image.
export default function EventInvitationCard({ event, settings, guest = {}, lifecycle, children, poster = false }) {
  const design = { ...DESIGN, ...settings }
  if (templateOf(design.template).front) return <article className={`event-invitation-card is-designed${templateOf(design.template).original ? ' is-original-card' : ''} event-template-${design.template} persona-${persona(event.type)} font-${design.font} tone-${design.tone}${design.photo?.url ? ' has-photo' : ''}${poster ? ' is-poster' : ''}${design.artwork === 'classic' ? '' : ' is-rich'}`} style={{ '--invitation-accent': design.accent }}>
    <InvitationFront event={event} settings={design} lifecycle={lifecycle} />
    {(!poster || (design.template === 'artwork' && design.photo?.url)) && <CardDetails event={event} design={design} guest={guest} lifecycle={lifecycle} poster={poster}>{children}</CardDetails>}
  </article>
  const wedding = event.type === 'wedding'
  // Events with no one being celebrated (a meetup, a conference) lead with the
  // event name; the host moves to the line below instead of taking the headline.
  const leadTitle = !wedding && event.type !== 'birthday' && !event.host?.honoreeName && Boolean(event.shared.title)
  const headline = wedding ? eventNames(event).join(' ') : leadTitle ? event.shared.title : eventNames(event)[0]
  const longest = Math.max(6, ...String(headline || '').split(/[\s-]+/).map(word => word.length))
  // The organizer's own photo or artwork. no-referrer keeps guest links out of image requests.
  // Invitations published before the artwork refresh keep their original look (see ClassicArtwork).
  const classic = usesClassicArtwork(design)
  const photo = design.photo?.url && design.photoPlacement !== 'backdrop' ? <CardPhoto key={design.photo.url} url={design.photo.url} placement={design.photoPlacement === 'portrait' ? 'portrait' : 'banner'} /> : null
  return <article className={`event-invitation-card event-template-${design.template} persona-${persona(event.type)} font-${design.font} layout-${design.layout} tone-${design.tone} imagery-${design.imagery}${classic ? ' art-classic' : ''}${poster ? ' is-poster' : ''}${photo ? ` has-photo photo-${design.photoPlacement === 'portrait' ? 'portrait' : 'banner'}` : ''}`} style={{ '--invitation-accent': design.accent, '--w': longest }}>
    {classic ? <ClassicArtwork design={design} wedding={wedding} /> : design.template === 'summit' && ['motif', 'geometric'].includes(design.imagery) ? <SummitField /> : <InvitationMotif template={design.template} imagery={design.imagery} accent={design.accent} tone={design.tone} />}
    <div className="event-invitation-content">
      <header className="card-head">
        {design.photoPlacement !== 'portrait' && photo}
        <p className="event-eyebrow">{event.type === 'custom' ? `You’re invited · ${typeLabel(event)}` : eventMeta(event.type).eyebrow}</p>
        {design.photoPlacement === 'portrait' && photo}
        {design.template === 'laurel' && design.imagery === 'motif' && !(photo && design.photoPlacement === 'portrait') && (classic ? <LaurelCrest /> : <InvitationMotif template="laurel-crest" imagery="motif" />)}
        <h2 className="card-names" style={classic ? classicNameStyle(design) : undefined}>{wedding
          ? <>{event.wedding.partner1Name}<span className="card-amp" aria-hidden="true">&amp;</span><span className="sr-only"> and </span>{event.wedding.partner2Name}</>
          : leadTitle ? event.shared.title : eventNames(event)[0]}</h2>
        {leadTitle ? event.host?.hostName && <p className="event-invitation-title">Hosted by {event.host.hostName}</p> : <p className="event-invitation-title">{event.shared.title}</p>}
        {design.showDescription && event.shared.description && <p className="card-description">{event.shared.description}</p>}
      </header>
      <div className="card-body">
        <hr />
        {!poster && <p className="card-greeting">{guest.greeting || `Dear ${guest.guestName},`}</p>}
        <p className="event-invitation-message">{design.message}</p>
        {!poster && guest.customMessage && <p className="card-note">{guest.customMessage}</p>}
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
