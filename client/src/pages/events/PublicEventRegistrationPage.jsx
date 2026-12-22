import Wordmark from '../../components/Wordmark'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { persona as personaOf } from './eventCatalog'
import EventInvitationCard from './EventInvitationCard'
import EventPublicSections from './EventPublicSections'
import InvitationScene from './InvitationScene'
import './eventStudio.css'
import './eventSetup.css'
import useErrorToast from '../../utils/useErrorToast'
import MadeWithVowLink from '../../components/invitation/MadeWithVowLink'

// Open registration for a public event. Registrants get their own personal
// invitation link (RSVP, details and entry pass); nothing about other guests
// or the event's capacity is shown.
export default function PublicEventRegistrationPage() {
  const { slug } = useParams()
  return <Registration key={slug} slug={slug} />
}
function Registration({ slug }) {
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [formError, setFormError] = useState('')
  useErrorToast(formError, { title: 'Registration not sent' })
  const [busy, setBusy] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    api.get(`/public-events/register/${slug}`, { skipAuth: true }).then(response => { if (mounted.current) setData(response.data) })
      .catch(err => { if (mounted.current) setError(err.response?.data?.message || 'Could not load this registration page.') })
    return () => { mounted.current = false }
  }, [slug])
  async function submit(event) {
    event.preventDefault()
    if (busy || !event.currentTarget.reportValidity()) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true); setFormError('')
    try {
      const response = await api.post(`/public-events/register/${slug}`, { guestName: fields.guestName.trim(), email: fields.email.trim(), phone: fields.phone.trim(), partySize: Number(fields.partySize || 1) }, { skipAuth: true })
      toast.success('You’re registered', { description: 'This is your personal invitation. Bookmark it to change your reply or show your entry pass.', duration: 8000 })
      navigate(`/event-invite/${response.data.token}`, { replace: true })
    } catch (err) {
      const message = err.response?.data?.message || 'Could not complete your registration. Please try again.'
      if (mounted.current) { setFormError(message); toast.error('Registration not completed', { description: message }) }
    } finally { if (mounted.current) setBusy(false) }
  }
  const persona = data ? personaOf(data.event.type) : 'occasion'
  const registration = data?.registration
  return <main className={`event-onboarding event-public invite-page-v2 persona-${persona}${data ? ` scene-${data.settings.template}` : ''}`} style={data ? { '--invitation-accent': data.settings.accent } : undefined}>
    <section className="invite-hero" aria-label="Event registration">
      {data && <div className="invite-hero-art"><InvitationScene event={data.event} template={data.settings.template} photo={data.settings.photoPlacement === 'backdrop' ? data.settings.photo?.url : ''} /></div>}
      <header className="invite-brand"><img src="/vowlink-mark.webp" alt="" /><Wordmark /></header>
      <div className="invite-stack">
        {!data && !error && <p role="status" className="event-notice">Loading event…</p>}
        {error && <div className="event-panel empty-state" role="alert"><Icon icon="lucide:calendar-x" aria-hidden="true" /><h2>Registration unavailable</h2><p className="event-muted">{error} If you were sent a personal invitation, open that link instead.</p></div>}
        {data && <div className="invite-unfold"><EventInvitationCard event={data.event} settings={data.settings} guest={{ guestName: 'Guest', greeting: 'You’re warmly invited,' }}>
          <div className="invite-rsvp register-panel">
            {registration.open ? <form className="register-form" onSubmit={submit} noValidate={false}>
              <h3>Register to attend</h3>
              <p className="event-muted">You’ll get a personal invitation link to manage your reply.</p>
              <fieldset disabled={busy}>
                <label>Full name<input name="guestName" required maxLength={160} autoComplete="name" /></label>
                <label>Email<input name="email" type="email" required maxLength={254} autoComplete="email" inputMode="email" /></label>
                <label>Phone<input name="phone" type="tel" required maxLength={20} minLength={7} autoComplete="tel" inputMode="tel" placeholder="0803 000 0000" /></label>
                {registration.partyMax > 1 && <label>People attending, including you<select name="partySize" defaultValue="1">{Array.from({ length: registration.partyMax }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}</select></label>}
              </fieldset>
              <button type="submit" className="btn is-primary" disabled={busy}>{busy ? 'Registering…' : 'Register'}</button>
              <p className="register-privacy">Your details go only to the organizer. Each email can register once.</p>
            </form>
              : <p className="event-notice" role="status">{registration.closed ? 'Registration has closed. Please contact the organizer.' : 'Registration is full. Please contact the organizer.'}</p>}
          </div>
        </EventInvitationCard></div>}
      </div>
    </section>
    {data && <div className="invite-sections"><EventPublicSections data={{ ...data, guest: { guestName: '' }, response: null, entry: null }} /></div>}
    {data?.settings?.footer === 'shown' && <MadeWithVowLink />}
  </main>
}
