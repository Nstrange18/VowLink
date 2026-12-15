import Wordmark from '../../components/Wordmark'
import { persona as personaOf } from './eventCatalog'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import api from '../../utils/api'
import { rsvpSchema } from '../../utils/schemas'
import RsvpModal from '../../components/invitation/RsvpModal'
import EventInvitationCard from './EventInvitationCard'
import EventPublicSections from './EventPublicSections'
import EventArt from './EventArt'
import InviteGlance from './InviteGlance'
import { toast } from '../../utils/toast'
import { Icon } from '@iconify/react'
import './eventStudio.css'
import './eventSetup.css'
import useErrorToast from '../../utils/useErrorToast'
import { DialogAlert } from './EventUi'

export default function PublicEventInvitationPage() {
  const { token } = useParams()
  return <PublicInvitation key={token} token={token} />
}
function PublicInvitation({ token }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [ended, setEnded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(false)
  useErrorToast(data && !show ? error : '', { title: 'Something went wrong' })
  const mounted = useRef(false)
  const pending = useRef(false)
  const dialog = useRef(null)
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
  const form = useForm({ resolver: zodResolver(rsvpSchema), defaultValues: { attending: 'Yes', numberOfGuests: 1, mealPreference: 'No Preference', guestEmail: '', message: '' } })
  useEffect(() => {
    mounted.current = true
    api.get(`/public-events/invitations/${token}`, { skipAuth: true }).then(response => {
      if (mounted.current) {
        setData(response.data); form.setValue('guestName', response.data.guest.guestName)
        if (response.data.response) {
          form.setValue('attending', response.data.response.attending)
          form.setValue('numberOfGuests', response.data.response.numberOfGuests || 1)
        }
      }
    }).catch(err => { if (mounted.current) { setEnded(err.response?.status === 410); setError(err.response?.data?.message || 'Could not load invitation.') } })
    return () => { mounted.current = false }
  }, [token, form])
  useEffect(() => {
    if (!show) return
    const element = dialog.current
    const opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : rsvpButton.current
    element.showModal()
    // The dialog unmounts on close, so native focus return is lost; restore it here.
    return () => { element.close(); opener?.focus({ preventScroll: true }) }
  }, [show])
  async function submit(values) {
    if (pending.current) return
    pending.current = true; setBusy(true); setError('')
    try {
      const result = await api.post(`/public-events/invitations/${token}/rsvp`, values, { skipAuth: true })
      if (mounted.current) { setData(current => ({ ...current, response: result.data.response })); setShow(false); toast.success('Thank you. Your response has been saved.') }
      // Reload guest-facing sections (entry pass, wishes) that depend on the response.
      api.get(`/public-events/invitations/${token}`, { skipAuth: true }).then(response => { if (mounted.current) setData(current => ({ ...current, content: response.data.content, entry: response.data.entry })) }).catch(() => {})
    } catch (err) { if (mounted.current) setError(err.response?.data?.message || 'Could not save your response. Your entered details are still here.') }
    finally { pending.current = false; if (mounted.current) setBusy(false) }
  }
  const rsvpLabel = data?.response ? 'Update response' : 'RSVP'
  const persona = data ? personaOf(data.event.type) : 'wedding'
  return <main className={`event-onboarding event-public invite-page-v2 persona-${persona}`}>
    <section className="invite-hero" aria-label="Your invitation">
      {data && <div className="invite-hero-art"><EventArt event={data.event} /></div>}
      <header className="invite-brand"><img src="/vowlink-mark.webp" alt="" /><Wordmark /></header>
      <div className="invite-stack">
        {!data && !error && <p role="status" className="event-notice">Loading invitation…</p>}
        {error && !data && <div className="event-panel empty-state" role={ended ? 'status' : 'alert'}><Icon icon={ended ? 'lucide:calendar-check' : 'lucide:mail-x'} aria-hidden="true" /><h2>{ended ? 'This event has ended' : 'Invitation unavailable'}</h2><p className="event-muted">{error}</p></div>}
                {data && <div className="invite-unfold"><EventInvitationCard {...data}>
          <div className="invite-rsvp">
            <p className="event-muted">This invitation is for up to {data.guest.allowedGuests} {data.guest.allowedGuests === 1 ? 'person' : 'people'}, including you.</p>
            {data.lifecycle?.notice && <p role="status" className={`event-lifecycle-notice is-${data.lifecycle.state}`}><Icon icon={data.lifecycle.state === 'cancelled' ? 'lucide:calendar-x' : data.lifecycle.state === 'postponed' ? 'lucide:calendar-clock' : 'lucide:calendar-check'} aria-hidden="true" /><span>{data.lifecycle.notice}{data.lifecycle.previousDate && data.lifecycle.state !== 'cancelled' ? ` It was first planned for ${new Date(`${data.lifecycle.previousDate}T12:00:00Z`).toLocaleDateString(undefined, { dateStyle: 'long' })}.` : ''}</span></p>}
            {data.response && <p role="status" className="rsvp-state"><Icon icon={data.response.attending === 'Yes' ? 'lucide:circle-check' : 'lucide:circle-minus'} aria-hidden="true" />Your response: {data.response.attending === 'Yes' ? `Attending · ${data.response.numberOfGuests} ${data.response.numberOfGuests === 1 ? 'person' : 'people'}` : 'Unable to attend'}</p>}
            {data.closed ? (data.lifecycle?.notice ? null : <p className="event-notice">RSVP is closed. Please contact the organizer.</p>) : <button ref={rsvpButton} className="btn is-primary" onClick={() => setShow(true)}>{rsvpLabel}</button>}
            {data.settings.rsvpDeadline && <p className="rsvp-deadline">Please respond by {new Date(data.settings.rsvpDeadline).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}.</p>}
          </div>
        </EventInvitationCard></div>}
      </div>
    </section>
    {data && <InviteGlance data={data} onRsvp={() => setShow(true)} />}
    {data && <div className="invite-sections"><EventPublicSections data={data} /></div>}
    {data && !data.closed && <div className={`invite-sticky-rsvp${stickyVisible ? ' is-visible' : ''}`} aria-hidden={!stickyVisible}>
      <p>{data.response ? 'Need to change your reply?' : `${data.guest.guestName}, will you join us?`}</p>
      <button className="btn is-primary" tabIndex={stickyVisible ? 0 : -1} onClick={() => setShow(true)}>{rsvpLabel}</button>
    </div>}
    {show && <dialog ref={dialog} className="event-rsvp-dialog" aria-label="Your RSVP" onCancel={event => { if (busy) event.preventDefault(); else setShow(false) }}><DialogAlert title="RSVP not sent">{error}</DialogAlert><RsvpModal embedded eventNeutral setShowForm={() => { if (!busy) setShow(false) }} handleSubmit={form.handleSubmit} onRsvpSubmit={submit} setRsvpFormActive={() => {}} register={form.register} errors={form.formState.errors} control={form.control} attending={form.watch('attending')} invitedCount={data.guest.allowedGuests} isSubmitting={form.formState.isSubmitting} rsvpSubmitting={busy} /></dialog>}
  </main>
}
