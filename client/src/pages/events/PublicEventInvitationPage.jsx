import { resolveGuestTheme, savedGuestTheme } from '../../utils/guestTheme'
import Wordmark from '../../components/Wordmark'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import api from '../../utils/api'
import { rsvpSchema } from '../../utils/schemas'
import RsvpModal from '../../components/invitation/RsvpModal'
import Celebration from './Celebration'
import InvitationExperience from './InvitationExperience'
import { GiftReturnNotice } from '../../components/gifts/SendGift'
import { toast } from '../../utils/toast'
import { Icon } from '@iconify/react'
import './eventStudio.css'
import './eventSetup.css'
import useErrorToast from '../../utils/useErrorToast'
import MadeWithVowLink from '../../components/invitation/MadeWithVowLink'
import { DialogAlert } from './EventUi'

export default function PublicEventInvitationPage({ setThemePreference }) {
  const { token } = useParams()
  return <PublicInvitation key={token} token={token} setThemePreference={setThemePreference} />
}
function PublicInvitation({ token, setThemePreference }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [ended, setEnded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(false)
  useErrorToast(data && !show ? error : '', { title: 'Something went wrong' })
  const mounted = useRef(false)
  const pending = useRef(false)
  // Read inside the load effect without making the invitation load again.
  const applyTheme = useRef(setThemePreference)
  useEffect(() => { applyTheme.current = setThemePreference }, [setThemePreference])
  const dialog = useRef(null)
  const [celebrate, setCelebrate] = useState(false)
  const endCelebration = useCallback(() => setCelebrate(false), [])
  const form = useForm({ resolver: zodResolver(rsvpSchema), defaultValues: { attending: 'Yes', numberOfGuests: 1, mealPreference: 'No Preference', guestEmail: '', message: '' } })
  useEffect(() => {
    mounted.current = true
    api.get(`/public-events/invitations/${token}`, { skipAuth: true }).then(response => {
      if (mounted.current) {
        setData(response.data); form.setValue('guestName', response.data.guest.guestName)
        // The organizer's default theme, unless this guest already chose one on this device.
        const start = savedGuestTheme(token) ? null : resolveGuestTheme(response.data.settings?.guestTheme)
        if (start) applyTheme.current?.(start, { savePreference: false })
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
    const opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null
    element.showModal()
    // The dialog unmounts on close, so native focus return is lost; restore it here.
    return () => { element.close(); opener?.focus({ preventScroll: true }) }
  }, [show])
  async function submit(values) {
    if (pending.current) return
    pending.current = true; setBusy(true); setError('')
    try {
      const result = await api.post(`/public-events/invitations/${token}/rsvp`, values, { skipAuth: true })
      if (mounted.current) { setData(current => ({ ...current, response: result.data.response })); setShow(false); setCelebrate(values.attending === 'Yes'); toast.success('Thank you. Your response has been saved.') }
      // Reload guest-facing sections (entry pass, wishes) that depend on the response.
      api.get(`/public-events/invitations/${token}`, { skipAuth: true }).then(response => { if (mounted.current) setData(current => ({ ...current, content: response.data.content, entry: response.data.entry })) }).catch(() => {})
    } catch (err) { if (mounted.current) setError(err.response?.data?.message || 'Could not save your response. Your entered details are still here.') }
    finally { pending.current = false; if (mounted.current) setBusy(false) }
  }
  return <main className="event-onboarding event-public invite-page-v2">
    {!data && <section className="invite-hero" aria-label="Your invitation">
      <header className="invite-brand"><img src="/vowlink-mark.webp" alt="" /><Wordmark /></header>
      {error ? <div className="event-panel empty-state" role={ended ? 'status' : 'alert'}><Icon icon={ended ? 'lucide:calendar-check' : 'lucide:mail-x'} aria-hidden="true" /><h2>{ended ? 'This event has ended' : 'Invitation unavailable'}</h2><p className="event-muted">{error}</p></div>
        : <div className="invite-loading" role="status"><img src="/vowlink-mark.webp" alt="" /><p>Loading invitation…</p></div>}
    </section>}
    <GiftReturnNotice />
    {data && <InvitationExperience data={data} token={token} onRsvp={() => setShow(true)} />}
    {data && data.settings.footer === 'shown' && <MadeWithVowLink />}
    {celebrate && <Celebration type={data.event.type} onDone={endCelebration} />}
    {show && <dialog ref={dialog} className="event-rsvp-dialog" aria-label="Your RSVP" onCancel={event => { if (busy) event.preventDefault(); else setShow(false) }}><DialogAlert title="RSVP not sent">{error}</DialogAlert><RsvpModal embedded eventNeutral setShowForm={() => { if (!busy) setShow(false) }} handleSubmit={form.handleSubmit} onRsvpSubmit={submit} setRsvpFormActive={() => {}} register={form.register} errors={form.formState.errors} control={form.control} attending={form.watch('attending')} invitedCount={data.guest.allowedGuests} isSubmitting={form.formState.isSubmitting} rsvpSubmitting={busy} /></dialog>}
  </main>
}
