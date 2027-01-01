import { useEffect, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import Wordmark from '../../components/Wordmark'
import { persona as personaOf } from './eventCatalog'
import { daysUntil } from './eventFormat'
import useFitToScreen from '../../utils/useFitToScreen'
import EventInvitationCard from './EventInvitationCard'
import { SaveInvitation } from './DownloadInvitation'
import EventPublicSections from './EventPublicSections'
import InvitationOpening from './InvitationOpening'
import InvitationScene from './InvitationScene'
import InviteGlance from './InviteGlance'
import GuestMusic from './GuestMusic'
import { openingOf, rememberOpening, shouldPlayOpening } from './invitationOpenings'
import './eventStudio.css'
import './eventSetup.css'
import './invitationExperience.css'

const peopleLabel = count => `${count} ${count === 1 ? 'person' : 'people'}`

// The whole guest page: opening, hero, details and sections. The organizer's
// full preview renders this same component, so the two cannot drift apart.
export default function InvitationExperience({ data, token, onRsvp, preview = false, playOpening }) {
  // The whole card shows on one screen; room is kept for the VowLink mark above it.
  const { ref: fitRef, style: fitStyle, wide: fitWide } = useFitToScreen({ reserve: 120 })
  const { event, settings, guest, lifecycle, response, closed } = data
  const [opening, setOpening] = useState(() => (preview ? Boolean(playOpening) : shouldPlayOpening({ settings, token, lifecycle, response, days: daysUntil(event.shared.eventDate) })))
  const [fromEnvelope] = useState(opening && openingOf(settings) !== 'digital')
  const [revealed, setRevealed] = useState(!opening)
  const page = useRef(null)
  const rsvpButton = useRef(null)
  const [stickyVisible, setStickyVisible] = useState(false)
  // Keep RSVP one tap away: a compact bar appears once the main button scrolls out of view.
  useEffect(() => {
    const target = rsvpButton.current
    if (!target || typeof IntersectionObserver === 'undefined') return undefined
    const observer = new IntersectionObserver(([entry]) => setStickyVisible(!entry.isIntersecting && entry.boundingClientRect.top < 0))
    observer.observe(target)
    return () => observer.disconnect()
  }, [data])
  useEffect(() => {
    if (!opening) return undefined
    document.documentElement.classList.add('invite-opening')
    return () => document.documentElement.classList.remove('invite-opening')
  }, [opening])
  function finishOpening() {
    if (!preview) rememberOpening(token)
    setOpening(false)
    requestAnimationFrame(() => page.current?.focus({ preventScroll: true }))
  }
  const rsvpLabel = response ? 'Update response' : 'RSVP'
  return <>
    {!opening && <GuestMusic music={settings.music} preview={preview} />}
    {opening && <InvitationOpening event={event} settings={settings} guest={guest} onReveal={() => setRevealed(true)} onDone={finishOpening} />}
    <div ref={page} tabIndex={-1} inert={opening} className={`invite-experience persona-${personaOf(event.type)} scene-${settings.template}${revealed ? '' : ' is-waiting'}${fromEnvelope ? ' from-envelope' : ''}`} style={{ '--invitation-accent': settings.accent }}>
      <section className="invite-hero" aria-label="Your invitation">
        <div className="invite-hero-art"><InvitationScene event={event} template={settings.template} photo={settings.photoPlacement === 'backdrop' ? settings.photo?.url : ''} /></div>
        <header className="invite-brand"><img src="/vowlink-mark.webp" alt="" /><Wordmark /></header>
        <div className="invite-stack"><div className={`invite-unfold${fitWide ? ' is-fit-wide' : ''}`} ref={fitRef} style={fitStyle}><EventInvitationCard event={event} settings={settings} guest={guest} lifecycle={lifecycle}>
          <div className="invite-rsvp">
            <p className="event-muted">This invitation is for up to {peopleLabel(guest.allowedGuests)}, including you.</p>
            {lifecycle?.notice && <p role="status" className={`event-lifecycle-notice is-${lifecycle.state}`}><Icon icon={lifecycle.state === 'cancelled' ? 'lucide:calendar-x' : lifecycle.state === 'postponed' ? 'lucide:calendar-clock' : 'lucide:calendar-check'} aria-hidden="true" /><span>{lifecycle.notice}{lifecycle.previousDate && lifecycle.state !== 'cancelled' ? ` It was first planned for ${new Date(`${lifecycle.previousDate}T12:00:00Z`).toLocaleDateString(undefined, { dateStyle: 'long' })}.` : ''}</span></p>}
            {response && <p role="status" className="rsvp-state"><Icon icon={response.attending === 'Yes' ? 'lucide:circle-check' : 'lucide:circle-minus'} aria-hidden="true" />Your response: {response.attending === 'Yes' ? `Attending · ${peopleLabel(response.numberOfGuests)}` : 'Unable to attend'}</p>}
            {closed ? (lifecycle?.notice ? null : <p className="event-notice">RSVP is closed. Please contact the organizer.</p>) : <button ref={rsvpButton} type="button" className="btn is-primary" onClick={onRsvp}>{rsvpLabel}</button>}
            {settings.rsvpDeadline && <p className="rsvp-deadline">Please respond by {new Date(settings.rsvpDeadline).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}.</p>}
          </div>
          {!preview && lifecycle?.state !== 'cancelled' && <SaveInvitation event={event} settings={settings} lifecycle={lifecycle} />}
        </EventInvitationCard></div></div>
      </section>
      <InviteGlance data={data} onRsvp={onRsvp} />
      <div className="invite-sections"><EventPublicSections data={data} token={preview ? null : token} /></div>
      {!closed && !preview && <div className={`invite-sticky-rsvp${stickyVisible ? ' is-visible' : ''}`} aria-hidden={!stickyVisible}>
        <p>{response ? 'Need to change your reply?' : `${guest.guestName}, will you join us?`}</p>
        <button type="button" className="btn is-primary" tabIndex={stickyVisible ? 0 : -1} onClick={onRsvp}>{rsvpLabel}</button>
      </div>}
    </div>
  </>
}
