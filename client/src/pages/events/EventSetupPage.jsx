import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import EventShell from './EventShell'

export default function EventSetupPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [event, setEvent] = useState(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)
  const [fields, setFields] = useState([])
  const [locationState, setLocationState] = useState('')
  const token = localStorage.getItem('token')
  useEffect(() => {
    if (!token) return
    let active = true
    setEvent(null); setError('')
    api.get(`/events/${id}`).then(response => { if (active) { setEvent(response.data.event); setLocationState(response.data.event.shared.locationState || '') } })
      .catch(err => { if (active) setError(err.response?.data?.message || 'Could not load event setup.') })
    return () => { active = false }
  }, [id, token, reload])
  useEffect(() => {
    if (event?.setupState === 'ready' && pathname.endsWith('/setup')) navigate(`/events/${id}`, { replace: true })
  }, [event?.setupState, id, navigate, pathname])
  if (!token) return <Navigate to="/admin/login" replace />
  async function save(submit) {
    submit.preventDefault()
    const complete = submit.nativeEvent.submitter?.value === 'complete'
    const form = submit.currentTarget
    const values = Object.fromEntries(new FormData(form))
    setBusy(true); setError(''); setSaved(''); setFields([])
    const shared = { title: values.title, ...(values.eventDate ? { eventDate: values.eventDate } : {}),
      ...(values.timezone ? { timezone: values.timezone } : {}), ...(values.locationState ? { locationState: values.locationState } : {}),
      locationName: values.locationName || '', locationAddress: values.locationAddress || '' }
    const details = event.type === 'wedding' ? { partner1Name: values.partner1Name, partner2Name: values.partner2Name } : { organizerName: values.organizerName, honoreeName: values.honoreeName }
    try {
      const response = await api.put(`/events/${id}/setup`, { shared, [event.type]: details, complete, revision: event.revision })
      setEvent(response.data.event); setSaved(complete ? 'Event setup complete.' : 'Draft saved. You can return to it later.')
    } catch (err) {
      const invalid = err.response?.data?.fields || []
      setFields(invalid); setError(err.response?.data?.message || 'Save interrupted. Your entered details are still here. Please retry.')
      const name = invalid[0]?.path?.split('.').pop()
      if (name) form.elements.namedItem(name)?.focus()
    } finally { setBusy(false) }
  }
  const invalid = name => fields.some(field => field.path === `shared.${name}` || field.path === `${event?.type}.${name}`)
  const ready = event?.setupState === 'ready'
  return <EventShell step={event && !ready ? 3 : undefined} eyebrow={ready ? 'Event overview' : 'The essentials'} title={event?.shared.title || 'Your event'} description={ready ? 'A home for your occasion. Your details are saved here whenever you return.' : 'Tell us a little about the occasion. Save a draft whenever you need a break.'}>
    <p className="event-back"><Link to="/events"><Icon icon="lucide:arrow-left" aria-hidden="true" />All your events</Link></p>
    {error && <div className="event-error" role="alert"><p>{error}</p>{fields.map(field => <p key={field.path}>{field.message}</p>)}<button type="button" onClick={() => setReload(value => value + 1)}>Reload saved setup</button></div>}
    {saved && <p role="status" className="event-notice">{saved}</p>}
    {!event && !error && <div role="status" aria-label="Loading setup" className="event-panel event-skeleton"><span /><span /><span /></div>}
    {ready ? <div className="event-overview-layout"><section className="event-panel event-summary">
      <div className="event-summary-heading"><span className="event-icon"><Icon icon={event.type === 'wedding' ? 'lucide:heart' : 'lucide:cake'} aria-hidden="true" /></span><div><p className="event-eyebrow">{event.type === 'wedding' ? 'Wedding' : 'Birthday'}</p><h2>{event.type === 'wedding' ? `${event.wedding.partner1Name} & ${event.wedding.partner2Name}` : `Celebrating ${event.birthday.honoreeName}`}</h2></div></div>
      <dl><div><dt><Icon icon="lucide:calendar-days" aria-hidden="true" />Date</dt><dd>{new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${event.shared.eventDate}T12:00:00Z`))}</dd></div>
        <div><dt><Icon icon="lucide:globe-2" aria-hidden="true" />Timezone</dt><dd>{event.shared.timezone}</dd></div>
        <div><dt><Icon icon="lucide:map-pin" aria-hidden="true" />Location</dt><dd>{event.shared.locationState === 'to_be_announced' ? 'To be announced' : event.shared.locationName}{event.shared.locationState === 'specified' && event.shared.locationAddress && <small>{event.shared.locationAddress}</small>}</dd></div>
        {event.type === 'birthday' && <div><dt><Icon icon="lucide:user-round" aria-hidden="true" />Organized by</dt><dd>{event.birthday.organizerName}</dd></div>}
      </dl></section><aside className="event-panel event-completion"><span className="event-icon"><Icon icon="lucide:check" aria-hidden="true" /></span><h2>Setup complete</h2><p>Your occasion has a place of its own.</p><p className="event-muted">This event is not published. Invitations and planning tools are not available for this new event yet. No paid plan has been applied.</p><Link to="/events" className="event-secondary">Back to your events</Link></aside></div> : event && <form className="event-panel event-form event-details-form" onSubmit={save} key={`${event.id}:${event.revision}`}>
      <div className="event-form-heading"><span className="event-status">{event.type === 'wedding' ? 'Wedding' : 'Birthday'} · Draft</span><h2>Make it your own</h2><p>Complete the essentials below. Everything else can wait.</p></div>
      <section className="event-form-section"><div className="event-section-label"><span>01</span><div><h3>The occasion</h3><p>A name, a date, and a timezone.</p></div></div><div className="event-section-fields">
      <label>Event title<input name="title" defaultValue={event.shared.title} required maxLength={200} aria-invalid={invalid('title')} /></label>
      <div className="event-field-grid"><label>Date<input name="eventDate" type="date" defaultValue={event.shared.eventDate || ''} aria-invalid={invalid('eventDate')} /></label>
        <label>Timezone<input name="timezone" defaultValue={event.shared.timezone || ''} placeholder="Africa/Lagos" list="event-timezones" aria-invalid={invalid('timezone')} /><datalist id="event-timezones"><option value="Africa/Lagos" /><option value="Europe/London" /><option value="America/New_York" /><option value="UTC" /></datalist></label></div>
      </div></section>
      <section className="event-form-section"><div className="event-section-label"><span>02</span><div><h3>{event.type === 'wedding' ? 'The two of you' : 'The people'}</h3><p>{event.type === 'wedding' ? 'Who are we celebrating?' : 'Yourself, or someone you love.'}</p></div></div><div className="event-section-fields">
      {event.type === 'wedding' ? <><label>Partner 1 name<input name="partner1Name" maxLength={160} defaultValue={event.wedding?.partner1Name || ''} aria-invalid={invalid('partner1Name')} /></label><label>Partner 2 name<input name="partner2Name" maxLength={160} defaultValue={event.wedding?.partner2Name || ''} aria-invalid={invalid('partner2Name')} /></label></> : <><label>Who is the birthday for?<input name="honoreeName" maxLength={160} defaultValue={event.birthday?.honoreeName || ''} aria-invalid={invalid('honoreeName')} /></label><label>Organizer name<input name="organizerName" maxLength={160} defaultValue={event.birthday?.organizerName || ''} aria-invalid={invalid('organizerName')} /></label><p className="event-muted">You can organize a birthday for yourself or someone else. No birth date or age is needed.</p></>}
      </div></section>
      <section className="event-form-section"><div className="event-section-label"><span>03</span><div><h3>The place</h3><p>Still deciding? Choose “To be announced.”</p></div></div><div className="event-section-fields">
      <label>Location status<select name="locationState" value={locationState} onChange={change => setLocationState(change.target.value)} aria-invalid={invalid('locationState')}><option value="">Choose a location status</option><option value="specified">Location confirmed</option><option value="to_be_announced">To be announced</option></select></label>
      <div className="event-location-fields" hidden={locationState !== 'specified'}>
      <label>Location name<input name="locationName" maxLength={200} defaultValue={event.shared.locationName || ''} aria-invalid={invalid('locationName')} /></label>
      <label><span className="event-label-title">Address <span>(optional)</span></span><input name="locationAddress" maxLength={500} defaultValue={event.shared.locationAddress || ''} /></label>
      </div>
      </div></section>
      <p className="event-muted">To complete setup, add a title, date, timezone, names, and a location or choose To be announced.</p>
      <div className="event-actions"><button className="event-secondary" value="draft" disabled={busy}>Save draft</button><button className="event-primary" value="complete" disabled={busy}>{busy ? 'Saving…' : 'Complete setup'}</button></div>
    </form>}
  </EventShell>
}
