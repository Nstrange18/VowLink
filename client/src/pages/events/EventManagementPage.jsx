import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import AuthenticatedEventBoundary from './AuthenticatedEventBoundary'
import { useEventScope } from './eventScope'
import EventShell from './EventShell'
import UnsavedSetupDialog from './UnsavedSetupDialog'
import useEventLeaveGuard from './useEventLeaveGuard'
import EventInvitationCard, { INVITATION_TEMPLATES } from './EventInvitationCard'
import { ScheduleEditor, FaqEditor, GalleryManager, WishesManager } from './EventContentEditors'
import EventCheckInPanel from './EventCheckInPanel'
import { SeatingManager, GiftsEditor } from './EventSeatingAndGifts'
import EventPlanPage from './EventPlanPage'
import EventGuests from './EventGuests'
import { SaveBar } from './EventUi'
import EventArt from './EventArt'
import UiGlyph from './UiGlyph'
import { EventNavGroups, NAV_LABELS } from './EventNavigation'
import { formatEventDate, formatWeekday, daysUntil, countdownLabel, timezoneCity, placeLabel, eventNames, hostName } from './eventFormat'
import { eventMeta, persona, scheduleShort, typeLabel } from './eventCatalog'
import { formatEventTime } from './eventTime'

const DESCRIPTIONS = { guests: 'Every guest and invitation belongs to this event.', invitation: 'Create an invitation that feels like your occasion.',
  schedule: 'Plan the moments guests will see on their invitation.', faq: 'Answer guest questions before they ask.', gallery: 'Photos shown on this event’s invitation.',
  wishes: 'Messages guests leave with their RSVP. You decide what appears.', 'check-in': 'Event-day entry with QR codes and usher access.',
  seating: 'Tables and seats for the people you invited.', gifts: 'Optional gift note and transfer details for guests.',
  plan: 'Prepare for free. Choose a plan when you are ready to publish.' }

export default function EventManagementPage({ view = 'dashboard' }) {
  const { id } = useParams()
  return <AuthenticatedEventBoundary workspaceId={`${id}:${view}`}><Management id={id} view={view} /></AuthenticatedEventBoundary>
}
function Management({ id, view }) {
  const isCurrent = useEventScope()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let active = true
    api.get(`/events/${id}/dashboard`).then(response => { if (active && isCurrent() && response.data.event.id === id) { setData(response.data); setError('') } }).catch(err => {
      if (active && isCurrent()) { if (err.response?.status === 409) setData({ draft: true }); else setError(err.response?.data?.message || 'Could not load this event.') }
    })
    return () => { active = false }
  }, [id, isCurrent, refresh])
  // Revalidate attendance on returning to a tab; never cache another event's data.
  useEffect(() => {
    const update = () => { if (document.visibilityState === 'visible' && isCurrent()) setRefresh(value => value + 1) }
    window.addEventListener('focus', update)
    return () => window.removeEventListener('focus', update)
  }, [isCurrent])
  if (data?.draft) return <Navigate to={`/events/${id}/setup`} replace />
  const event = data?.event
  const reload = () => setRefresh(value => value + 1)
  return <EventShell persona={event?.type} bare title={event?.shared.title || 'Your event'} currentEvent={event}
    sidebar={event ? <StudioNav id={id} view={view} event={event} data={data} /> : null}
    drawerNav={event ? <EventNavGroups id={id} view={view} event={event} data={data} showNotes /> : null}>
    {!event && <header className="event-heading"><p className="event-eyebrow">Event workspace</p><h1>{error ? 'Event unavailable' : 'Loading your event'}</h1></header>}
    {error && <div role="alert" className="event-error">{error}<button onClick={reload}>Retry</button></div>}
    {!data && !error && <div className="event-panel event-skeleton" role="status" aria-label="Loading event"><span /><span /><span /></div>}
    {event && <>
        {view !== 'dashboard' && <Masthead event={event} data={data} intro={DESCRIPTIONS[view]} label={NAV_LABELS(event)[view]} />}
        {view === 'dashboard' && <Dashboard data={data} refresh={reload} />}
        {view === 'guests' && <EventGuests key={id} id={id} published={data.settings.published && data.publicationEnabled} event={event} deadline={data.settings.rsvpDeadline} counts={data.counts} onChanged={reload} />}
        {view === 'invitation' && <InvitationEditor key={id} initial={data} />}
        {view === 'schedule' && <ScheduleEditor key={id} id={id} type={event.type} />}
        {view === 'faq' && <FaqEditor key={id} id={id} />}
        {view === 'gallery' && <GalleryManager key={id} id={id} type={event.type} />}
        {view === 'wishes' && <WishesManager key={id} id={id} />}
        {view === 'check-in' && <EventCheckInPanel key={id} id={id} features={data.features} />}
        {view === 'seating' && <SeatingManager key={id} id={id} features={data.features} />}
        {view === 'plan' && <EventPlanPage key={id} id={id} dashboard={data} onActivated={reload} />}
        {view === 'gifts' && <GiftsEditor key={id} id={id} type={event.type} />}
    </>}
  </EventShell>
}
function StudioNav({ id, view, event, data }) {
  return <nav className="studio-nav surface" aria-label="Event navigation"><EventNavGroups id={id} view={view} event={event} data={data} /></nav>
}
function Masthead({ event, data, intro, label }) {
  return <header className="masthead surface rise">
    <span className="masthead-mark" aria-hidden="true"><Icon icon={eventMeta(event.type).icon} /></span>
    <div><p className="eyebrow">{label}</p><h1>{event.shared.title}</h1>{intro && <p className="page-intro">{intro}</p>}</div>
    <div className="masthead-meta"><StatusChips data={data} /></div>
  </header>
}
function StatusChips({ data }) {
  return <>
    <span className={`chip ${data.plan ? 'is-accent' : 'is-quiet'}`}><Icon icon={data.plan ? 'lucide:sparkles' : 'lucide:pencil-ruler'} aria-hidden="true" />{data.plan ? `${data.plan.label} plan` : 'Free preparation'}</span>
    <span className={`chip ${data.settings.published ? 'is-success' : 'is-quiet'}`}><span className="chip-dot" aria-hidden="true" />{data.settings.published ? 'Invitations live' : 'Not published'}</span>
  </>
}
function Dashboard({ data, refresh }) {
  const { event, counts, settings, plan } = data
  const isCurrent = useEventScope()
  const [content, setContent] = useState(null)
  useEffect(() => {
    let active = true
    api.get(`/events/${event.id}/content`).then(response => { if (active && isCurrent()) setContent(response.data.content) }).catch(() => { if (active && isCurrent()) setContent(false) })
    return () => { active = false }
  }, [event.id, isCurrent])
  const days = daysUntil(event.shared.eventDate)
  const names = eventNames(event)
  const replied = counts.accepted + counts.declined
  const replyRate = counts.invitations ? Math.round((replied / counts.invitations) * 100) : 0
  const base = `/events/${event.id}`
  const steps = [
    ['Add your guests', counts.invitations ? `${counts.invitations} invitation${counts.invitations === 1 ? '' : 's'} ready` : (['wedding', 'birthday'].includes(event.type) ? 'Start with family and close friends' : 'Invite the people you want there'), counts.invitations > 0, `${base}/guests`, 'Add guests'],
    [event.type === 'wedding' ? 'Plan the order of the day' : `Plan the ${scheduleShort(event.type).toLowerCase()}`, content?.schedule?.length ? `${content.schedule.length} moment${content.schedule.length === 1 ? '' : 's'} on the timeline` : 'Guests love knowing what comes next', Boolean(content?.schedule?.length), `${base}/schedule`, 'Plan it'],
    ['Choose a plan', plan ? `${plan.label} is active for this event` : 'Free to prepare, pay when you publish', Boolean(plan), `${base}/plan`, 'Compare plans'],
    ['Publish your invitation', settings.published ? 'Guests can open their links and RSVP' : data.publicationEnabled ? 'Publishing makes every guest link live' : 'Publishing is switched off on this server', settings.published, plan ? `${base}/plan` : `${base}/invitation`, plan ? 'Publish' : 'Preview'],
  ]
  const remaining = steps.filter(step => !step[2]).length
  return <>
    <section className="command-hero rise" aria-labelledby="event-title">
      <EventArt event={event} />
      {days !== null && days >= 0 && <p className="hero-countdown"><strong>{days === 0 ? 'Today' : days.toLocaleString()}</strong>{days > 0 && <span>{countdownLabel(days)}</span>}</p>}
      <div className="command-hero-copy">
        <p className="eyebrow"><Icon icon={eventMeta(event.type).icon} aria-hidden="true" />{event.type === 'wedding' ? 'Wedding celebration' : event.type === 'birthday' ? 'Birthday celebration' : typeLabel(event)}</p>
        <h1 id="event-title" className="command-title">{event.shared.title}</h1>
        <p className="hero-sub">{event.type === 'wedding' ? names.join(' & ') : event.type === 'birthday' || event.host?.honoreeName ? `Celebrating ${names[0] || 'someone special'}${hostName(event) ? ` · hosted by ${hostName(event)}` : ''}` : `Hosted by ${names[0] || 'you'}`}</p>
        <div className="hero-facts">
          <span><Icon icon="lucide:calendar-days" aria-hidden="true" />{formatWeekday(event.shared.eventDate)}, {formatEventDate(event.shared.eventDate)}</span>
          <span><Icon icon={event.shared?.format === 'virtual' ? 'lucide:video' : 'lucide:map-pin'} aria-hidden="true" />{placeLabel(event.shared)}</span>
          <span><Icon icon="lucide:globe" aria-hidden="true" />{timezoneCity(event.shared.timezone)} time</span>
        </div>
        <div className="hero-facts"><StatusChips data={data} /></div>
      </div>
    </section>

    <div className="command-grid">
      <section className="command-card surface rise-2" aria-labelledby="rsvp-heading">
        <header><h3 id="rsvp-heading">Responses</h3><button type="button" className="btn is-ghost" onClick={refresh}><Icon icon="lucide:refresh-cw" aria-hidden="true" />Refresh</button></header>
        {counts.invitations === 0 ? <div className="empty-inline"><strong>No guests yet</strong><span>Add your first invitations to start tracking replies here.</span><Link className="btn is-primary" to={`${base}/guests`}><Icon icon="lucide:user-plus" aria-hidden="true" />Add guests</Link></div>
          : <div className="rsvp-meter">
            <div className="ring" style={{ '--value': replyRate }} role="img" aria-label={`${replied} of ${counts.invitations} invitations have replied`}><div><strong>{replyRate}%</strong><span>replied</span></div></div>
            <dl className="stat-list">
              <div className="is-key"><dt>Attending</dt><dd>{counts.attending}<small>people</small></dd></div>
              <div><dt>Awaiting reply</dt><dd>{counts.awaiting}</dd></div>
              <div><dt>Accepted invitations</dt><dd>{counts.accepted}</dd></div>
              <div><dt>Declined invitations</dt><dd>{counts.declined}</dd></div>
              <div><dt>Invitations</dt><dd>{counts.invitations}</dd></div>
              <div><dt>People invited</dt><dd>{counts.invited}{plan && <small>of {plan.guests} on your plan</small>}</dd></div>
              {data.features?.checkIn?.available && <div><dt>Checked in</dt><dd>{counts.checkedIn}<small>{counts.checkedInPeople} people</small></dd></div>}
            </dl>
          </div>}
      </section>
      <section className="command-card surface rise-3" aria-labelledby="next-heading">
        <header><h3 id="next-heading">{remaining ? 'Your next steps' : 'Everything is in place'}</h3><span className="chip is-quiet">{steps.length - remaining} of {steps.length} done</span></header>
        <ol className="checklist">{steps.map(([title, detail, done, href, cta]) => <li key={title} className={done ? 'is-done' : ''}>
          <span className="check-dot" aria-hidden="true">{done ? <UiGlyph name="check" /> : null}</span>
          <span className="check-label"><strong>{title}</strong><small>{detail}</small></span>
          {!done ? <Link to={href}>{cta}</Link> : <span className="sr-only">Done</span>}
        </li>)}</ol>
      </section>
    </div>

    <div className="command-grid">
      <section className="command-card surface" aria-labelledby="day-heading">
        <header><h3 id="day-heading">{event.type === 'wedding' ? 'On the day' : eventMeta(event.type).schedule || 'On the day'}</h3><Link to={`${base}/schedule`}>Edit</Link></header>
        {content === null ? <div className="event-skeleton" role="status" aria-label="Loading schedule"><span /><span /></div>
          : content?.schedule?.length ? <ol className="timeline-mini">{content.schedule.slice(0, 5).map((item, index) => <li key={index}><time>{formatEventTime(item.startTime)}</time><div><strong>{item.title}</strong>{item.location && <small>{item.location}</small>}</div></li>)}</ol>
            : <div className="empty-inline"><span>Add ceremony times, speeches or the cake moment. Guests see them on their invitation.</span><Link to={`${base}/schedule`}>Plan the day</Link></div>}
      </section>
      <section className="command-card surface" aria-labelledby="tools-heading">
        <header><h3 id="tools-heading">Shortcuts</h3></header>
        <div className="quick-actions">
          <Link className="quick-action" to={`${base}/guests`}><Icon icon="lucide:users" aria-hidden="true" /><strong>Guests</strong><small>{counts.invitations} invitations</small></Link>
          <Link className="quick-action" to={`${base}/invitation`}><Icon icon="lucide:mail-open" aria-hidden="true" /><strong>Invitation</strong><small>{settings.template === 'floral' ? 'Floral' : 'Minimalist'} design</small></Link>
          <Link className="quick-action" to={`${base}/wishes`}><Icon icon="lucide:heart-handshake" aria-hidden="true" /><strong>Wishes</strong><small>Messages from guests</small></Link>
          <Link className="quick-action" to={`${base}/setup`}><Icon icon="lucide:settings-2" aria-hidden="true" /><strong>Details</strong><small>Date, venue, names</small></Link>
        </div>
      </section>
    </div>
  </>
}
// Curated accents per personality; any custom colour is still allowed.
const WEDDING_SWATCHES = [['Champagne gold', '#96702e'], ['Midnight navy', '#1f3a5f'], ['Sage', '#5f7a5a'], ['Dusty rose', '#a0566a'], ['Burgundy', '#7a2633'], ['Ink', '#26303f']]
const OCCASION_SWATCHES = [['Midnight navy', '#1f3a5f'], ['Teal', '#1f7a72'], ['Champagne gold', '#96702e'], ['Plum', '#5b3a6e'], ['Forest', '#2f5d45'], ['Ink', '#26303f']]
const BIRTHDAY_SWATCHES = [['Coral', '#d9603b'], ['Saffron', '#c98a0b'], ['Teal', '#1f7a72'], ['Berry', '#a3346b'], ['Royal blue', '#2f55c0'], ['Champagne gold', '#96702e']]
function InvitationEditor({ initial }) {
  const isCurrent = useEventScope()
  const [event, setEvent] = useState(initial.event)
  const [values, setValues] = useState(initial.settings)
  const [savedValues, setSavedValues] = useState(initial.settings)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [device, setDevice] = useState('desktop')
  const pending = useRef(null)
  const dirty = JSON.stringify(values) !== JSON.stringify(savedValues)
  const blocker = useEventLeaveGuard(dirty, busy, isCurrent)
  function save() {
    if (pending.current) return pending.current
    setBusy(true); setError(''); setNotice('')
    pending.current = (async () => {
      try {
        const response = await api.put(`/events/${event.id}/invitation`, { ...values, revision: event.revision })
        if (!isCurrent()) return false
        if (response.data.event.id !== event.id) throw new Error('Unexpected event response')
        setEvent(response.data.event); setValues(response.data.settings); setSavedValues(response.data.settings); setNotice('Invitation changes saved.'); return true
      } catch (err) { if (isCurrent()) setError(err.response?.data?.message || 'Save interrupted. Your edits are still here.'); return false }
      finally { pending.current = null; if (isCurrent()) setBusy(false) }
    })()
    return pending.current
  }
  const change = patch => { setValues(current => ({ ...current, ...patch })); setNotice('') }
  const canPublish = initial.publicationEnabled && (initial.plan || savedValues.published)
  const swatches = persona(event.type) === 'wedding' ? WEDDING_SWATCHES : persona(event.type) === 'birthday' ? BIRTHDAY_SWATCHES : OCCASION_SWATCHES
  return <>
    {error && <p role="alert" className="event-error">{error} Your edits have been retained. Reload this page to load changes from another tab.</p>}
    <div className="builder">
      <form className="builder-controls" id="invitation-builder" onSubmit={submit => { submit.preventDefault(); save() }}>
        <fieldset className="event-form-fields" disabled={busy}>
          <section className="builder-section surface event-form" aria-labelledby="b-template"><h3 id="b-template"><span>1</span>Template</h3>
            <div className="template-picker" role="radiogroup" aria-labelledby="b-template">{INVITATION_TEMPLATES.map(template => <label key={template.id} className="template-option">
              <input type="radio" name="template" value={template.id} checked={values.template === template.id} onChange={() => change({ template: template.id })} aria-label={`${template.name} template`} />
              <span className="template-thumb" aria-hidden="true"><EventInvitationCard event={event} settings={{ ...values, template: template.id }} guest={{ guestName: 'Guest', allowedGuests: 1 }} /></span>
              <strong>{template.name}</strong><small>{template.note}</small>
            </label>)}</div>
          </section>
          <section className="builder-section surface event-form" aria-labelledby="b-colour"><h3 id="b-colour"><span>2</span>Accent colour</h3>
            <div className="swatches" role="radiogroup" aria-labelledby="b-colour">{swatches.map(([name, hex]) => <label key={hex} className="swatch" title={name} style={{ '--swatch': hex }}>
              <input type="radio" name="accent" value={hex} checked={values.accent.toLowerCase() === hex} onChange={() => change({ accent: hex })} aria-label={name} /><span />
            </label>)}
              <label className="swatch-custom"><input type="color" value={values.accent} onChange={e => change({ accent: e.target.value })} aria-label="Custom accent colour" />Custom</label></div>
          </section>
          <section className="builder-section surface event-form" aria-labelledby="b-words"><h3 id="b-words"><span>3</span>Words &amp; timing</h3>
            <div><label>Invitation message<textarea required maxLength={2000} rows={5} value={values.message} onChange={e => change({ message: e.target.value })} aria-describedby="message-meta" /></label><p id="message-meta" className="field-meta"><span>Shown under each guest’s name</span><span>{values.message.length} / 2000</span></p></div>
            <label>RSVP deadline (optional, UTC)<input type="datetime-local" value={values.rsvpDeadline ? values.rsvpDeadline.slice(0, 16) : ''} onChange={e => change({ rsvpDeadline: e.target.value ? `${e.target.value}:00.000Z` : null })} /></label>
          </section>
          <section className="builder-section surface event-form" aria-labelledby="b-publish"><h3 id="b-publish"><span>4</span>Publish</h3>
            <label className="publish-row"><input type="checkbox" checked={values.published} disabled={!canPublish} onChange={e => change({ published: e.target.checked })} />
              <span><strong>Publish guest invitation links</strong><small>{!initial.publicationEnabled ? 'Publishing is switched off on this server while new events are prepared for launch.' : !initial.plan && !savedValues.published ? 'Choose a plan for this event before publishing.' : 'Applies when you save. Unpublishing turns off guest links and RSVP.'}</small></span></label>
            {initial.publicationEnabled && !initial.plan && !savedValues.published && <Link className="btn" to={`/events/${event.id}/plan`}><Icon icon="lucide:sparkles" aria-hidden="true" />Compare plans</Link>}
          </section>
        </fieldset>
      </form>
      <section className="builder-stage" aria-label="Invitation preview">
        <div className="stage-toolbar"><p className="eyebrow">Live preview</p>
          <div className="segmented" role="group" aria-label="Preview size">{[['desktop', 'Desktop'], ['mobile', 'Phone']].map(([key, label]) => <button key={key} type="button" aria-pressed={device === key} onClick={() => setDevice(key)}><Icon icon={key === 'desktop' ? 'lucide:monitor' : 'lucide:smartphone'} aria-hidden="true" /> {label}</button>)}</div></div>
        <div className="stage"><EventArt event={event} /><div className={`stage-frame is-${device}`}><div className="device"><EventInvitationCard event={event} settings={values} guest={{ guestName: 'Your guest', allowedGuests: 1 }} /></div></div></div>
      </section>
    </div>
    <SaveBar form="invitation-builder" region="Save invitation" busy={busy} dirty={dirty} notice={notice} />
    <UnsavedSetupDialog blocker={blocker} busy={busy} dirty={dirty} error={error} save={save} isCurrent={isCurrent} completed />
  </>
}
