import { useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import AuthenticatedEventBoundary from './AuthenticatedEventBoundary'
import { useEventScope } from './eventScope'
import EventShell from './EventShell'
import UnsavedSetupDialog from './UnsavedSetupDialog'
import { templateName } from './invitationTemplates'
import EventInvitationBuilder from './EventInvitationBuilder'
import EventWhatsAppOneSend from './EventWhatsAppOneSend'
import { ScheduleEditor, FaqEditor, GalleryManager, WishesManager } from './EventContentEditors'
import EventCheckInPanel from './EventCheckInPanel'
import { SeatingManager, GiftsEditor } from './EventSeatingAndGifts'
import EventPlanPage from './EventPlanPage'
import EventLifecyclePanel from './EventLifecyclePanel'
import EventGuests from './EventGuests'
import { LoadFailed, SaveBar } from './EventUi'
import EventArt from './EventArt'
import UiGlyph from './UiGlyph'
import { EventNavGroups, NAV_LABELS } from './EventNavigation'
import { lifecycleChip, notUpcoming, dateTba } from './eventLifecycle'
import { formatEventDate, formatWeekday, daysUntil, countdownLabel, timezoneCity, placeLabel, eventNames, hostName } from './eventFormat'
import { eventMeta, scheduleShort, typeLabel } from './eventCatalog'
import { formatEventTime } from './eventTime'
import useErrorToast from '../../utils/useErrorToast'

const DESCRIPTIONS = { guests: 'Every guest and invitation belongs to this event.', invitation: 'Create an invitation that feels like your occasion.',
  schedule: 'Plan the moments guests will see on their invitation.', faq: 'Answer guest questions before they ask.', gallery: 'A slideshow, grid or masonry of photos on this event’s invitation.',
  wishes: 'Messages guests leave with their RSVP. You decide what appears.', 'check-in': 'Event-day entry with QR codes and usher access.',
  seating: 'Tables and seats for the people you invited.', gifts: 'Optional gift note and transfer details for guests.',
  plan: 'Prepare for free. Choose a plan when you are ready to publish.',
  lifecycle: 'Postpone, cancel or repeat this event, download your data and see when it is archived.',
  whatsapp: 'Send personalised WhatsApp invitations to the guests you choose, in one go.' }

export default function EventManagementPage({ view = 'dashboard' }) {
  const { id } = useParams()
  return <AuthenticatedEventBoundary workspaceId={`${id}:${view}`}><Management id={id} view={view} /></AuthenticatedEventBoundary>
}
function Management({ id, view }) {
  const isCurrent = useEventScope()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  useErrorToast(error, { title: 'Could not load this event', retry: () => setRefresh(value => value + 1) })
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
    {!event && error && <LoadFailed title="This event did not load" retry={reload} />}
    {!data && !error && <div className="event-panel event-skeleton" role="status" aria-label="Loading event"><span /><span /><span /></div>}
    {event && <>
        {view !== 'dashboard' && <Masthead event={event} data={data} intro={DESCRIPTIONS[view]} label={NAV_LABELS(event)[view]} />}
        {view === 'dashboard' && <Dashboard data={data} refresh={reload} />}
        {view === 'guests' && <EventGuests key={id} id={id} published={data.settings.published && data.publicationEnabled} event={event} deadline={data.settings.rsvpDeadline} counts={data.counts} limit={data.guestLimit} plan={data.plan} onChanged={reload} />}
        {view === 'invitation' && <EventInvitationBuilder key={id} initial={data} />}
        {view === 'schedule' && <ScheduleEditor key={id} id={id} type={event.type} />}
        {view === 'faq' && <FaqEditor key={id} id={id} />}
        {view === 'gallery' && <GalleryManager key={id} id={id} />}
        {view === 'wishes' && <WishesManager key={id} id={id} />}
        {view === 'check-in' && <EventCheckInPanel key={id} id={id} features={data.features} />}
        {view === 'seating' && <SeatingManager key={id} id={id} features={data.features} />}
        {view === 'plan' && <EventPlanPage key={id} id={id} dashboard={data} onActivated={reload} />}
        {view === 'gifts' && <GiftsEditor key={id} id={id} type={event.type} />}
        {view === 'whatsapp' && <EventWhatsAppOneSend key={id} id={id} />}
        {view === 'lifecycle' && <EventLifecyclePanel key={id} id={id} onChanged={reload} />}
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
  const life = lifecycleChip(data.event?.lifecycle)
  if (life) return <>
    <span className={`chip ${data.plan ? 'is-accent' : 'is-quiet'}`}><Icon icon={data.plan ? 'lucide:sparkles' : 'lucide:pencil-ruler'} aria-hidden="true" />{data.plan ? `${data.plan.label} plan` : 'Free preparation'}</span>
    <Link className={`chip ${life[1]}`} to={`/events/${data.event.id}/lifecycle`}><Icon icon={life[2]} aria-hidden="true" />{life[0]}</Link>
  </>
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
  const life = event.lifecycle
  const days = notUpcoming(life) ? null : daysUntil(event.shared.eventDate)
  const lifeNote = LIFECYCLE_NOTES[life?.state]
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
          <span><Icon icon="lucide:calendar-days" aria-hidden="true" />{dateTba(life) ? 'Postponed · new date to be announced' : <>{formatWeekday(event.shared.eventDate)}, {formatEventDate(event.shared.eventDate)}{event.shared.startTime && ` · ${formatEventTime(event.shared.startTime)}`}</>}</span>
          <span><Icon icon={event.shared?.format === 'virtual' ? 'lucide:video' : 'lucide:map-pin'} aria-hidden="true" />{placeLabel(event.shared)}</span>
          <span><Icon icon="lucide:globe" aria-hidden="true" />{timezoneCity(event.shared.timezone)} time</span>
        </div>
        <div className="hero-facts"><StatusChips data={data} /></div>
      </div>
    </section>
    {lifeNote && <p className={`lifecycle-banner is-${life.state}`} role="status"><Icon icon={lifeNote[0]} aria-hidden="true" /><span>{lifeNote[1]}</span><Link to={`${base}/lifecycle`}>Status & data</Link></p>}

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
          : content?.schedule?.length ? <ol className="timeline-mini">{content.schedule.slice(0, 5).map((item, index) => <li key={index}><time>{formatEventTime(item.startTime)}</time><div><strong>{item.title}</strong>{item.nextDay && <small>Next day</small>}{item.endInvalid && <small>End time needs correcting</small>}{item.location && <small>{item.location}</small>}</div></li>)}</ol>
            : <div className="empty-inline"><span>Add ceremony times, speeches or the cake moment. Guests see them on their invitation.</span><Link to={`${base}/schedule`}>Plan the day</Link></div>}
      </section>
      <section className="command-card surface" aria-labelledby="tools-heading">
        <header><h3 id="tools-heading">Shortcuts</h3></header>
        <div className="quick-actions">
          <Link className="quick-action" to={`${base}/guests`}><Icon icon="lucide:users" aria-hidden="true" /><strong>Guests</strong><small>{counts.invitations} invitations</small></Link>
          <Link className="quick-action" to={`${base}/invitation`}><Icon icon="lucide:mail-open" aria-hidden="true" /><strong>Invitation</strong><small>{templateName(settings.template)} design</small></Link>
          <Link className="quick-action" to={`${base}/wishes`}><Icon icon="lucide:heart-handshake" aria-hidden="true" /><strong>Wishes</strong><small>Messages from guests</small></Link>
          <Link className="quick-action" to={`${base}/setup`}><Icon icon="lucide:settings-2" aria-hidden="true" /><strong>Details</strong><small>Date, venue, names</small></Link>
        </div>
      </section>
    </div>
  </>
}
const LIFECYCLE_NOTES = {
  postponed: ['lucide:calendar-clock', 'This event is postponed. Guests see a notice on their invitation and can still reply.'],
  cancelled: ['lucide:calendar-x', 'This event is cancelled. Guests see a notice; replies, entry, payments and WhatsApp sends are off.'],
  completed: ['lucide:calendar-check', 'This event has taken place. Replies are closed. It will be archived 30 days after it ended.'],
  archived: ['lucide:archive', 'This event is archived and read-only. Guest links are closed. Restore it from Status & data.'],
}
