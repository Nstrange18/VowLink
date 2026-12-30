import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import EventShell from './EventShell'
import AuthenticatedEventBoundary from './AuthenticatedEventBoundary'
import { useEventScope } from './eventScope'
import EventArt from './EventArt'
import { DialogAlert, LoadFailed, Sheet } from './EventUi'
import { lifecycleChip, notUpcoming, dateTba } from './eventLifecycle'
import { formatEventDate, daysUntil, countdownLabel, placeLabel, eventNames } from './eventFormat'
import { formatEventTime } from './eventTime'
import { GROUPS, eventMeta, persona, typeLabel } from './eventCatalog'
import useErrorToast from '../../utils/useErrorToast'

export default function EventsPage() {
  return <AuthenticatedEventBoundary><AccountEvents /></AuthenticatedEventBoundary>
}

function AccountEvents() {
  const isCurrent = useEventScope()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attemptKey] = useState(() => {
    const owner = JSON.parse(localStorage.getItem('user'))
    return `event-creation-attempt:${owner.id || owner._id}`
  })
  const [attempt, setAttempt] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(attemptKey) || 'null') } catch { return null }
  })
  const [type, setType] = useState(attempt?.input?.type || '')
  const [title, setTitle] = useState(attempt?.input?.shared?.title || '')
  const [reload, setReload] = useState(0)
  // A draft that is still being recovered reopens the dialog after a reload.
  const [creating, setCreating] = useState(() => Boolean(attempt))
  useErrorToast(creating ? '' : error, { title: data ? 'Something went wrong' : 'Could not load your events', retry: data ? undefined : () => setReload(value => value + 1) })
  useEffect(() => {
    let active = true
    api.get('/events').then(response => { if (active && isCurrent()) { setData(response.data); setError('') } })
      .catch(err => { if (active && isCurrent()) setError(err.response?.data?.message || 'Could not load your events.') })
    return () => { active = false }
  }, [isCurrent, reload])
  const draftCount = data?.events.filter(item => item.setupState === 'draft').length || 0
  async function create(event) {
    event.preventDefault(); setError(''); setBusy(true)
    const input = attempt?.input || { type, shared: { title: title.trim() } }
    const pending = attempt || { key: crypto.randomUUID(), input }
    sessionStorage.setItem(attemptKey, JSON.stringify(pending)); setAttempt(pending)
    try {
      const response = await api.post('/events', pending.input, { headers: { 'Idempotency-Key': pending.key } })
      if (!isCurrent()) return
      sessionStorage.removeItem(attemptKey); setAttempt(null)
      navigate(`/events/${response.data.event.id}/setup`)
    } catch (err) {
      if (!isCurrent()) return
      setError(err.response?.data?.message || 'Connection interrupted. Retry to safely recover this draft.')
      if (err.response && err.response.status < 500) {
        sessionStorage.removeItem(attemptKey); setAttempt(null)
      }
    } finally { if (isCurrent()) setBusy(false) }
  }
  const hasEvents = Boolean(data?.events.length || data?.legacyWedding)
  const showCreation = !hasEvents || creating || Boolean(attempt)
  const ready = (data?.events || []).filter(item => item.setupState === 'ready')
  const drafts = (data?.events || []).filter(item => item.setupState !== 'ready')
  // Feature the next upcoming event; past and undated events follow in order.
  const upcoming = ready.filter(item => !notUpcoming(item.lifecycle) && (daysUntil(item.shared.eventDate) ?? -1) >= 0).sort((a, b) => a.shared.eventDate.localeCompare(b.shared.eventDate))
  const featured = upcoming[0] || null
  const others = ready.filter(item => item !== featured)
  const owner = (() => { try { return JSON.parse(localStorage.getItem('user')) } catch { return null } })()
  const firstName = (owner?.displayName || '').split(' ')[0]
  const creationForm = data && <form onSubmit={create} className={hasEvents ? 'event-form event-create-form is-dialog' : 'event-panel event-form event-create-form'}>
        <div className="event-form-heading">{!hasEvents && <h2>Your first event</h2>}<p>Start small. Your draft will be saved to your account.</p></div>
        <fieldset disabled={busy || Boolean(attempt)} className="event-type-picker"><legend>What kind of event?</legend>
          {GROUPS.map(group => {
            const values = data.types.filter(value => eventMeta(value).group === group)
            return values.length > 0 && <div key={group} className="event-type-group"><p className="event-type-group-title">{group}</p><div className="event-types">
              {values.map(value => <label key={value} className={`${type === value ? 'event-type selected' : 'event-type'} persona-${persona(value)}`}>
                <input type="radio" name="eventType" value={value} required checked={type === value} aria-label={eventMeta(value).label} onChange={() => setType(value)} />
                <Icon icon={eventMeta(value).icon} aria-hidden="true" />
                <span className="event-type-copy"><strong>{eventMeta(value).label}</strong><span>{eventMeta(value).blurb}</span></span>
              </label>)}
            </div></div>
          })}
        </fieldset>
        <label>Event title<input value={title} onChange={event => setTitle(event.target.value)} required maxLength={200} disabled={busy || Boolean(attempt)} placeholder="Give your event a name" /></label>
        <p className="event-muted">You can change the title during setup.</p>
        {hasEvents && creating && <DialogAlert title="Draft not created">{error}</DialogAlert>}
        <div className="event-create-actions">{hasEvents && <button type="button" className="btn" onClick={() => setCreating(false)} disabled={busy}>Cancel</button>}<button className="event-primary" disabled={busy || (!attempt && draftCount >= data.maxDrafts)}>{busy ? 'Creating draft…' : attempt ? 'Retry draft creation' : 'Create draft'}</button></div>
      </form>
  if (hasEvents) return <EventShell bare title="Your events">
    <section className="portfolio-hero rise">
      <h1 className="eyebrow">Your events{firstName ? <span aria-hidden="true"> · {firstName}</span> : null}</h1>
      <p className="display">{featured ? 'Every celebration, beautifully in hand.' : 'Your celebrations, all in one place.'}</p>
      <p>Each occasion has its own guests, invitation and plan. Pick up where you left off, or start something new.</p>
      <div className="portfolio-actions"><button type="button" className="btn is-primary" data-tour="welcome-create" onClick={() => setCreating(true)} aria-haspopup="dialog"><Icon icon="lucide:plus" aria-hidden="true" />Create an event</button></div>
    </section>
    {creating && <Sheet title="Start another occasion" className="sheet-wide sheet-create" onClose={() => { if (!busy) setCreating(false) }}>{creationForm}</Sheet>}
    {featured && <FeaturedEvent item={featured} />}
    {(others.length > 0 || data.legacyWedding) && <section aria-labelledby="occasions-heading">
      <div className="section-head"><h2 id="occasions-heading">{featured ? 'More occasions' : 'Your occasions'}<span className="count">{others.length + (data.legacyWedding ? 1 : 0)}</span></h2></div>
      <ul className="portfolio-list" data-tour="welcome-events">
        {data.legacyWedding && <li className="event-tile persona-wedding" data-tour="welcome-wedding"><div className="tile-art"><div className="event-art is-wedding" aria-hidden="true" /><div className="tile-chips"><span className="chip is-accent">Existing wedding</span>{data.legacyPlan && <span className="chip">{data.legacyPlan} plan</span>}</div></div>
          <div className="tile-body"><p className="eyebrow">Wedding</p><h3>Your wedding</h3><p className="tile-date">{data.legacyPlan ? `Your ${data.legacyPlan} plan, original tools and guest details stay here.` : 'Your original tools, purchases and guest details.'}</p><Link className="tile-link" to="/admin/dashboard">Open wedding dashboard<Icon icon="lucide:arrow-up-right" aria-hidden="true" /></Link></div></li>}
        {others.map(item => <EventTile key={item.id} item={item} />)}
      </ul>
    </section>}
    {drafts.length > 0 && <section aria-labelledby="drafts-heading">
      <div className="section-head"><h2 id="drafts-heading">Drafts<span className="count">{drafts.length} of {data.maxDrafts}</span></h2></div>
      <ul className="portfolio-list">{drafts.map(item => <EventTile key={item.id} item={item} />)}</ul>
    </section>}
    <p className="draft-note"><Icon icon="lucide:info" aria-hidden="true" />{draftCount} of {data.maxDrafts} unfinished drafts. Each event has its own plan, so a new event never inherits a plan from another event or your original wedding. WhatsApp credits stay on your account.</p>
  </EventShell>
  return <EventShell step={data && !hasEvents ? 2 : undefined} eyebrow="A new occasion" title="What are you planning?" description="Weddings, birthdays, launches, dinners or something all your own. Pick a kind of event and give it a name. The rest can come together later.">
    {error && !data && <LoadFailed title="Your events did not load" retry={() => setReload(value => value + 1)} />}
    {!data && !error && <div className="event-panel event-skeleton" role="status" aria-label="Loading your events"><span /><span /><span /></div>}
    {data && <>
      {showCreation && creationForm}
      <p className="event-footnote">{draftCount} of {data.maxDrafts} unfinished drafts. Each event has its own plan, so a new event never inherits a plan from another event or your original wedding. WhatsApp credits stay on your account.</p>
    </>}
  </EventShell>
}

function StatusChips({ item }) {
  if (item.setupState !== 'ready') return <span className="chip is-quiet"><Icon icon="lucide:pencil" aria-hidden="true" />Draft</span>
  const life = lifecycleChip(item.lifecycle)
  if (life) return <span className={`chip ${life[1]}`}><Icon icon={life[2]} aria-hidden="true" />{life[0]}</span>
  return <>
    <span className={`chip ${item.summary?.plan ? 'is-accent' : 'is-quiet'}`}>{item.summary?.plan ? `${item.summary.plan.label} plan` : 'Free preparation'}</span>
    <span className={`chip ${item.published ? 'is-success' : 'is-quiet'}`}><span className="chip-dot" aria-hidden="true" />{item.published ? 'Live' : 'Not published'}</span>
  </>
}
const subtitle = item => item.type === 'wedding' ? eventNames(item).join(' & ') : item.type === 'birthday' ? (eventNames(item)[0] ? `For ${eventNames(item)[0]}` : '')
  : item.host?.honoreeName ? `For ${item.host.honoreeName}` : item.host?.hostName ? `Hosted by ${item.host.hostName}` : ''
function FeaturedEvent({ item }) {
  const days = daysUntil(item.shared.eventDate)
  const summary = item.summary || {}
  return <article data-tour="welcome-events" className={`feature-event persona-${persona(item.type)} rise-2`} aria-labelledby={`feature-${item.id}`}>
    <div className="feature-art"><EventArt event={item} monogram /><p className="countdown-badge"><strong>{days === 0 ? 'Today' : days.toLocaleString()}</strong><span>{countdownLabel(days)}</span></p></div>
    <div className="feature-copy">
      <div className="hero-facts"><span className="eyebrow">Next up · {typeLabel(item)}</span></div>
      <h2 id={`feature-${item.id}`}>{item.shared.title}</h2>
      {subtitle(item) && <p className="feature-names">{subtitle(item)}</p>}
      <p className="muted">{formatEventDate(item.shared.eventDate, 'full')}{item.shared.startTime && `, ${formatEventTime(item.shared.startTime)}`} · {placeLabel(item.shared)}</p>
      <dl className="feature-facts">
        <div><dt>Invitations</dt><dd>{summary.guests ?? 0}</dd></div>
        <div><dt>Replied</dt><dd>{summary.replied ?? 0}</dd></div>
        <div><dt>Attending</dt><dd>{summary.attending ?? 0}</dd></div>
      </dl>
      <div className="hero-facts"><StatusChips item={item} /></div>
      <div className="portfolio-actions"><Link className="btn is-primary" to={`/events/${item.id}`}>Open event<Icon icon="lucide:arrow-right" aria-hidden="true" /></Link><Link className="btn" to={`/events/${item.id}/invitation`}>Invitation</Link></div>
    </div>
  </article>
}
function EventTile({ item }) {
  const summary = item.summary || {}
  const ready = item.setupState === 'ready'
  const replied = summary.guests ? Math.round((summary.replied / summary.guests) * 100) : 0
  return <li className={`event-tile persona-${persona(item.type)}${ready ? '' : ' is-draft'}`}>
    <div className="tile-art"><EventArt event={item} /><div className="tile-chips"><StatusChips item={item} /></div></div>
    <div className="tile-body">
      <p className="eyebrow">{typeLabel(item)}</p>
      <h3>{item.shared.title}</h3>
      <p className="tile-date">{dateTba(item.lifecycle) ? 'Postponed · new date to be announced' : item.shared.eventDate ? formatEventDate(item.shared.eventDate) : 'Date to be decided'}{subtitle(item) ? ` · ${subtitle(item)}` : ''}</p>
      {ready && <><p className="tile-stats"><span><strong>{summary.guests ?? 0}</strong> invitations</span><span><strong>{summary.attending ?? 0}</strong> attending</span></p>
        <div className="tile-progress" role="img" aria-label={`${replied}% of invitations replied`}><span style={{ width: `${replied}%` }} /></div></>}
      <Link className="tile-link" to={`/events/${item.id}${ready ? '' : '/setup'}`}>{ready ? 'Open event' : 'Resume setup'}<Icon icon="lucide:arrow-up-right" aria-hidden="true" /></Link>
    </div>
  </li>
}
