import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import EventShell from './EventShell'
import { EventNavGroups } from './EventNavigation'
import AuthenticatedEventBoundary from './AuthenticatedEventBoundary'
import { useEventScope } from './eventScope'
import UnsavedSetupDialog from './UnsavedSetupDialog'
import EventTimezoneSelect from './EventTimezoneSelect'
import { FORMATS, detailKey, eventMeta, formatOf, typeLabel } from './eventCatalog'
import { eventNames, hostName } from './eventFormat'
import { formatEventTime } from './eventTime'
import { toast } from '../../utils/toast'
import { SaveBar } from './EventUi'
import useErrorToast from '../../utils/useErrorToast'

function setupNeeds(type, generic, format) {
  const items = ['a title', 'date', 'timezone', generic ? 'host' : 'names']
  if (type === 'custom') items.push('the kind of event')
  if (format !== 'virtual') items.push('a location (or To be announced)')
  if (format !== 'physical') items.push('an online link')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

export default function EventSetupPage() {
  const { id } = useParams()
  const { state, pathname } = useLocation()
  return <AuthenticatedEventBoundary workspaceId={`${id}:${pathname.endsWith('/setup') ? 'setup' : 'overview'}:${state?.setupReloadKey || ''}`}><WorkspaceSetup id={id} /></AuthenticatedEventBoundary>
}

function WorkspaceSetup({ id }) {
  const isCurrent = useEventScope()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [event, setEvent] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [completedHere, setCompletedHere] = useState(false)
  const [fields, setFields] = useState([])
  const [locationState, setLocationState] = useState('')
  const [format, setFormat] = useState('physical')
  const formRef = useRef(null)
  const pending = useRef(null)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => isCurrent() && (dirty || busy) && currentLocation.key !== nextLocation.key)
  const errorText = error ? [error, ...fields.map(field => field.message)].filter(Boolean).join(' ') : ''
  useErrorToast(blocker.state === 'blocked' ? '' : errorText, { title: 'Setup not saved', retry: () => navigate(pathname, { replace: true, state: { setupReloadKey: crypto.randomUUID() } }), retryLabel: 'Reload saved setup' })
  useEffect(() => {
    let active = true
    setEvent(null); setError(''); setFields([]); setLocationState(''); setFormat('physical')
    api.get(`/events/${id}`).then(response => { if (active && isCurrent() && response.data.event.id === id) { setEvent(response.data.event); setLocationState(response.data.event.shared.locationState || ''); setFormat(formatOf(response.data.event.shared)) } })
      .catch(err => { if (active && isCurrent()) setError(err.response?.data?.message || 'Could not load event setup.') })
    return () => { active = false }
  }, [id, isCurrent])
  useEffect(() => {
    if (completedHere && !dirty && !busy && blocker.state === 'unblocked') navigate(`/events/${id}`, { replace: true })
  }, [completedHere, dirty, busy, id, navigate, blocker.state])
  useEffect(() => {
    if (busy || !error || blocker.state === 'blocked' || !isCurrent()) return
    const names = new Set(fields.map(item => item.path?.split('.').pop()))
    const field = [...(formRef.current?.elements || [])].find(element => names.has(element.name))
    if (field) field.focus()
  }, [fields, error, busy, blocker.state, isCurrent])
  useEffect(() => {
    if (!dirty && !busy) return
    function warn(unload) {
      if (!isCurrent()) return
      unload.preventDefault()
      unload.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, busy, isCurrent])
  function saveSetup(complete = false) {
    if (pending.current) return pending.current
    const form = formRef.current
    if (!form || !isCurrent()) return Promise.resolve(false)
    const wasReady = event.setupState === 'ready'
    complete = wasReady || complete
    if (!form.checkValidity()) {
      const invalid = [...form.elements].find(field => field.name && field.validity && !field.validity.valid)
      setError('Check the highlighted event details.')
      setFields(invalid ? [{ path: `shared.${invalid.name}`, message: invalid.validationMessage }] : [])
      return Promise.resolve(false)
    }
    const values = Object.fromEntries(new FormData(form))
    setBusy(true); setError(''); setFields([])
    const shared = { title: values.title, ...(values.eventDate ? { eventDate: values.eventDate } : {}), ...(values.startTime ? { startTime: values.startTime } : {}),
      ...(values.timezone ? { timezone: values.timezone } : {}), ...(values.locationState ? { locationState: values.locationState } : {}),
      locationName: values.locationName || '', locationAddress: values.locationAddress || '',
      format: values.format || 'physical', onlineUrl: values.format && values.format !== 'physical' ? (values.onlineUrl || '').trim() : '', description: (values.description || '').trim() }
    const key = detailKey(event.type)
    const details = key === 'wedding' ? { partner1Name: values.partner1Name, partner2Name: values.partner2Name }
      : key === 'birthday' ? { organizerName: values.organizerName, honoreeName: values.honoreeName }
        : { hostName: values.hostName, honoreeName: values.honoreeName || '', ...(event.type === 'custom' ? { customCategory: values.customCategory } : {}) }
    const operation = Promise.resolve().then(async () => {
      try {
        const response = await api.put(`/events/${id}/setup`, { shared, [key]: details, complete, revision: event.revision })
        if (!isCurrent()) return false
        if (response.data.event.id !== id) throw new Error('Unexpected workspace response')
        setDirty(false)
        setEvent(response.data.event); setLocationState(response.data.event.shared.locationState || ''); setFormat(formatOf(response.data.event.shared))
        toast.success(wasReady ? 'Changes saved' : complete ? 'Event setup complete' : 'Draft saved', { id: `event-setup-${id}`, description: wasReady ? 'Guests see the new details on their invitation.' : complete ? undefined : 'You can return to it later.' })
        if (!wasReady && complete) setCompletedHere(true)
        return true
      } catch (err) {
        if (!isCurrent()) return false
        const invalid = err.response?.data?.fields || []
        setFields(invalid); setError(err.response?.data?.message || 'Save interrupted. Your entered details are still here. Please retry.')
        return false
      } finally {
        pending.current = null
        if (isCurrent()) setBusy(false)
      }
    })
    pending.current = operation
    return operation
  }
  function trackChanges(change) {
    const original = { locationState: event.shared.locationState || '', timezone: event.shared.timezone || '' }
    const changed = [...change.currentTarget.elements].some(field => !field.name ? false
      : field.type === 'radio' || field.type === 'checkbox' ? field.checked !== field.defaultChecked
        : field.tagName === 'SELECT' ? field.value !== (original[field.name] ?? '') : field.value !== field.defaultValue)
    setDirty(changed)
  }
  const invalid = name => fields.some(field => field.path === `shared.${name}` || field.path === `${detailKey(event?.type)}.${name}`)
  const meta = eventMeta(event?.type)
  const generic = event && detailKey(event.type) === 'host'
  const ready = event?.setupState === 'ready'
  const editing = pathname.endsWith('/setup')
  const nav = ready ? <nav className="studio-nav surface" aria-label="Event navigation"><EventNavGroups id={id} view="settings" event={event} /></nav> : null
  return <EventShell currentEvent={event} persona={event?.type} sidebar={nav} drawerNav={ready ? <EventNavGroups id={id} view="settings" event={event} showNotes /> : null} step={event && !ready ? 3 : undefined} eyebrow={ready ? editing ? 'Edit event details' : 'Event overview' : 'The essentials'} title={event?.shared.title || 'Your event'} description={ready ? editing ? 'Update your event details, then save. All required details must stay filled in.' : 'A home for your occasion. Your details are saved here whenever you return.' : 'Tell us a little about the occasion. Save a draft whenever you need a break.'}>
    {!ready && <p className="event-back"><Link to="/events"><Icon icon="lucide:arrow-left" aria-hidden="true" />All your events</Link></p>}
    {!event && !error && <div role="status" aria-label="Loading setup" className="event-panel event-skeleton"><span /><span /><span /></div>}
    {ready && !editing ? <div className="event-overview-layout"><section className="event-panel event-summary">
      <div className="event-summary-heading"><span className="event-icon"><Icon icon={meta.icon} aria-hidden="true" /></span><div><p className="event-eyebrow">{typeLabel(event)}</p><h2>{event.type === 'wedding' ? eventNames(event).join(' & ') : generic && !event.host?.honoreeName ? `Hosted by ${event.host?.hostName}` : `Celebrating ${eventNames(event)[0]}`}</h2></div></div>
      <dl><div><dt><Icon icon="lucide:calendar-days" aria-hidden="true" />Date</dt><dd>{new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${event.shared.eventDate}T12:00:00Z`))}{event.shared.startTime && `, ${formatEventTime(event.shared.startTime)}`}</dd></div>
        <div><dt><Icon icon="lucide:globe-2" aria-hidden="true" />Timezone</dt><dd>{event.shared.timezone}</dd></div>
        <div><dt><Icon icon={FORMATS.find(item => item.value === formatOf(event.shared)).icon} aria-hidden="true" />Format</dt><dd>{FORMATS.find(item => item.value === formatOf(event.shared)).label}</dd></div>
        {formatOf(event.shared) !== 'virtual' && <div><dt><Icon icon="lucide:map-pin" aria-hidden="true" />Location</dt><dd>{event.shared.locationState === 'to_be_announced' ? 'To be announced' : event.shared.locationName}{event.shared.locationState === 'specified' && event.shared.locationAddress && <small>{event.shared.locationAddress}</small>}</dd></div>}
        {formatOf(event.shared) !== 'physical' && <div><dt><Icon icon="lucide:link" aria-hidden="true" />Online link</dt><dd>Shared with invited guests</dd></div>}
        {hostName(event) && <div><dt><Icon icon="lucide:user-round" aria-hidden="true" />{event.type === 'birthday' ? 'Organized by' : 'Hosted by'}</dt><dd>{hostName(event)}</dd></div>}
      </dl></section><aside className="event-panel event-completion"><span className="event-icon"><Icon icon="lucide:check" aria-hidden="true" /></span><h2>Setup complete</h2><p>Your occasion has a place of its own.</p><p className="event-muted">Your details are saved. Open your event workspace to manage guests and invitations. No paid plan has been applied.</p><Link to={`/events/${id}/setup`} className="event-primary">Edit event details</Link><Link to="/events" className="event-secondary">Back to your events</Link></aside></div> : event && <form ref={formRef} id="event-setup-form" className="event-panel event-form event-details-form" onChange={trackChanges} onSubmit={submit => { submit.preventDefault(); saveSetup(submit.nativeEvent.submitter?.value === 'complete') }} key={`${event.id}:${event.revision}`}>
      <fieldset className="event-form-fields" disabled={busy} aria-label="Event setup details">
      {!ready && <div className="event-form-heading"><span className="event-status">{typeLabel(event)} · Draft</span><h2>Make it your own</h2><p>Complete the essentials below. Everything else can wait.</p></div>}
      <section className="event-form-section"><div className="event-section-label"><span>01</span><div><h3>The occasion</h3><p>A name, when it happens, and a few words about it.</p></div></div><div className="event-section-fields">
      <label>Event title<input name="title" defaultValue={event.shared.title} required maxLength={200} aria-invalid={invalid('title')} /></label>
      {event.type === 'custom' && <label>What kind of event is it?<input name="customCategory" maxLength={60} defaultValue={event.host?.customCategory || ''} placeholder="e.g. Book launch, Reunion, Naming ceremony" aria-invalid={invalid('customCategory')} /></label>}
      <div className="event-field-grid is-datetime"><label>Date<input name="eventDate" type="date" defaultValue={event.shared.eventDate || ''} aria-invalid={invalid('eventDate')} /></label>
        <label>Start time (optional)<input name="startTime" type="time" defaultValue={event.shared.startTime || ''} aria-invalid={invalid('startTime')} /></label>
        <EventTimezoneSelect defaultValue={event.shared.timezone || ''} invalid={invalid('timezone')} /></div>
      <label>About the event (optional)<textarea name="description" rows={3} maxLength={2000} defaultValue={event.shared.description || ''} placeholder="What is happening and why guests should come. This appears on the invitation, under the title." aria-invalid={invalid('description')} /></label>
      </div></section>
      <section className="event-form-section"><div className="event-section-label"><span>02</span><div><h3>{event.type === 'wedding' ? 'The two of you' : generic ? 'The host' : 'The people'}</h3><p>{event.type === 'wedding' ? 'Who are we celebrating?' : generic ? 'Who guests should expect to hear from.' : 'Yourself, or someone you love.'}</p></div></div><div className="event-section-fields">
      {event.type === 'wedding' ? <div className="event-field-grid"><label>Partner 1 name<input name="partner1Name" maxLength={160} defaultValue={event.wedding?.partner1Name || ''} aria-invalid={invalid('partner1Name')} /></label><label>Partner 2 name<input name="partner2Name" maxLength={160} defaultValue={event.wedding?.partner2Name || ''} aria-invalid={invalid('partner2Name')} /></label></div> : event.type === 'birthday' ? <><label>Who is the birthday for?<input name="honoreeName" maxLength={160} defaultValue={event.birthday?.honoreeName || ''} aria-invalid={invalid('honoreeName')} /></label><label>Organizer name<input name="organizerName" maxLength={160} defaultValue={event.birthday?.organizerName || ''} aria-invalid={invalid('organizerName')} /></label><p className="event-muted">You can organize a birthday for yourself or someone else. No birth date or age is needed.</p></> : null}
      {generic && <><label>Host name<input name="hostName" maxLength={160} defaultValue={event.host?.hostName || ''} placeholder={meta.hostHint || 'Your name, family or organisation'} aria-invalid={invalid('hostName')} /></label>
        {meta.honoree && <label><span className="event-label-title">{meta.honoree.replace(' (optional)', '')} <span>(optional)</span></span><input name="honoreeName" maxLength={160} defaultValue={event.host?.honoreeName || ''} placeholder={meta.honoreeHint || ''} /></label>}
      </>}
      </div></section>
      <section className="event-form-section"><div className="event-section-label"><span>03</span><div><h3>The place</h3><p>In person, online or both. Still deciding? Choose “To be announced.”</p></div></div><div className="event-section-fields">
      <fieldset className="event-format-choice" aria-describedby="format-help"><legend>How will guests attend?</legend><div className="event-format-options">
        {FORMATS.map(item => <label key={item.value} className={format === item.value ? 'event-format is-selected' : 'event-format'}><input type="radio" name="format" value={item.value} defaultChecked={formatOf(event.shared) === item.value} onChange={() => setFormat(item.value)} /><Icon icon={item.icon} aria-hidden="true" /><span><strong>{item.label}</strong><small>{item.blurb}</small></span></label>)}
      </div><p id="format-help" className="event-muted">Online links are shown only to invited guests.</p></fieldset>
      <div className="event-online-fields" hidden={format === 'physical'}><label>Online link<input name="onlineUrl" type="url" inputMode="url" maxLength={500} placeholder="https://" defaultValue={event.shared.onlineUrl || ''} aria-invalid={invalid('onlineUrl')} /></label></div>
      <div hidden={format === 'virtual'} className="event-place-fields">
      <label>Location status<select name="locationState" value={locationState} onChange={change => setLocationState(change.target.value)} aria-invalid={invalid('locationState')}><option value="">Choose a location status</option><option value="specified">Location confirmed</option><option value="to_be_announced">To be announced</option></select></label>
      <div className="event-location-fields" hidden={locationState !== 'specified'}>
      <label>Location name<input name="locationName" maxLength={200} defaultValue={event.shared.locationName || ''} aria-invalid={invalid('locationName')} /></label>
      <label><span className="event-label-title">Address <span>(optional)</span></span><input name="locationAddress" maxLength={500} defaultValue={event.shared.locationAddress || ''} /></label>
      </div>
      </div>
      </div></section>
      {!ready && <p className="event-muted">To complete setup, add {setupNeeds(event.type, generic, format)}.</p>}
      {!ready && <div className="event-actions"><button className="event-secondary" value="draft" disabled={busy}>Save draft</button><button className="event-primary" value="complete" disabled={busy}>{busy ? 'Saving…' : 'Complete setup'}</button></div>}
      </fieldset>
    </form>}
    {ready && editing && <SaveBar form="event-setup-form" region="Save event details" busy={busy} dirty={dirty} />}
    <UnsavedSetupDialog blocker={blocker} busy={busy} dirty={dirty} error={error} save={saveSetup} isCurrent={isCurrent} completed={ready} />
  </EventShell>
}
