import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import EventShell from './EventShell'

export default function EventsPage() {
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attemptKey] = useState(() => {
    try { return `event-creation-attempt:${JSON.parse(localStorage.getItem('user') || '{}').id || 'unknown'}` } catch { return 'event-creation-attempt:unknown' }
  })
  const [attempt, setAttempt] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(attemptKey) || 'null') } catch { return null }
  })
  const [type, setType] = useState(attempt?.input?.type || '')
  const [title, setTitle] = useState(attempt?.input?.shared?.title || '')
  const [reload, setReload] = useState(0)
  const [creating, setCreating] = useState(false)
  const token = localStorage.getItem('token')
  useEffect(() => {
    if (!token) return
    let active = true
    api.get('/events').then(response => { if (active) { setData(response.data); setError('') } })
      .catch(err => { if (active) setError(err.response?.data?.message || 'Could not load your events.') })
    return () => { active = false }
  }, [token, reload])
  if (!token) return <Navigate to="/admin/login" replace />
  const draftCount = data?.events.filter(item => item.setupState === 'draft').length || 0
  async function create(event) {
    event.preventDefault(); setError(''); setBusy(true)
    const input = attempt?.input || { type, shared: { title: title.trim() } }
    const pending = attempt || { key: crypto.randomUUID(), input }
    sessionStorage.setItem(attemptKey, JSON.stringify(pending)); setAttempt(pending)
    try {
      const response = await api.post('/events', pending.input, { headers: { 'Idempotency-Key': pending.key } })
      sessionStorage.removeItem(attemptKey); setAttempt(null)
      navigate(`/events/${response.data.event.id}/setup`)
    } catch (err) {
      setError(err.response?.data?.message || 'Connection interrupted. Retry to safely recover this draft.')
      if (err.response && err.response.status < 500) {
        sessionStorage.removeItem(attemptKey); setAttempt(null)
      }
    } finally { setBusy(false) }
  }
  const hasEvents = Boolean(data?.events.length)
  const showCreation = !hasEvents || creating || Boolean(attempt)
  return <EventShell step={data && !hasEvents ? 2 : undefined} eyebrow={hasEvents ? 'Your space on VowLink' : 'A new occasion'} title={hasEvents ? 'Your events' : 'What are you celebrating?'} description={hasEvents ? 'Every occasion, in its own space. Return to an event or start something new.' : 'Choose an occasion and give it a name. The rest can come together later.'}>
    {error && <p role="alert" className="event-error">{error} <button type="button" onClick={() => setReload(value => value + 1)}>Reload events</button></p>}
    {!data && !error && <div className="event-panel event-skeleton" role="status" aria-label="Loading your events"><span /><span /><span /></div>}
    {data && <>
      {data.legacyWedding && <p className="event-notice">Your existing wedding tools and purchases remain in your <Link to="/admin/dashboard">wedding dashboard</Link>.</p>}
      {hasEvents && <section className="event-saved" aria-labelledby="saved-events"><div className="event-section-heading"><h2 id="saved-events">Your occasions <span>{data.events.length}</span></h2><button type="button" className="event-secondary" onClick={() => setCreating(value => !value)}>{creating ? 'Close new event' : 'Create an event'}<Icon icon="lucide:plus" aria-hidden="true" /></button></div>
        <ul className="event-card-grid">{data.events.map(item => <li key={item.id} className="event-card">
          <div className="event-card-top"><span className="event-icon"><Icon icon={item.type === 'wedding' ? 'lucide:heart' : 'lucide:cake'} aria-hidden="true" /></span><span className={`event-status ${item.setupState === 'ready' ? 'is-ready' : ''}`}>{item.setupState === 'ready' ? 'Setup complete' : 'Draft'}</span></div>
          <p className="event-eyebrow">{item.type === 'wedding' ? 'Wedding' : 'Birthday'}</p><h3>{item.shared.title}</h3>
          <p className="event-muted">{item.shared.eventDate || 'Date to be decided'}</p>
          <Link className="event-card-link" to={`/events/${item.id}${item.setupState === 'ready' ? '' : '/setup'}`}>{item.setupState === 'ready' ? 'Open event' : 'Resume setup'}<Icon icon="lucide:arrow-up-right" aria-hidden="true" /></Link>
        </li>)}</ul>
      </section>}
      {showCreation && <form onSubmit={create} className="event-panel event-form event-create-form">
        <div className="event-form-heading"><h2>{hasEvents ? 'Start another occasion' : 'Your first event'}</h2><p>Start small. Your draft will be saved to your account.</p></div>
        <fieldset disabled={busy || Boolean(attempt)}><legend>Event type</legend><div className="event-types">
          {data.types.map(value => <label key={value} className={type === value ? 'event-type selected' : 'event-type'}>
            <input type="radio" name="eventType" value={value} required checked={type === value} aria-label={value === 'wedding' ? 'Wedding' : 'Birthday'} onChange={() => setType(value)} />
            <Icon icon={value === 'wedding' ? 'lucide:heart' : 'lucide:cake'} aria-hidden="true" />
            <span className="event-type-copy"><strong>{value === 'wedding' ? 'Wedding' : 'Birthday'}</strong><span>{value === 'wedding' ? 'A day to begin your next chapter.' : 'For you, or someone worth celebrating.'}</span></span>
          </label>)}
        </div></fieldset>
        <label>Event title<input value={title} onChange={event => setTitle(event.target.value)} required maxLength={200} disabled={busy || Boolean(attempt)} placeholder="Give your event a name" /></label>
        <p className="event-muted">You can change the title during setup.</p>
        <button className="event-primary" disabled={busy || (!attempt && draftCount >= data.maxDrafts)}>{busy ? 'Creating draft…' : attempt ? 'Retry draft creation' : 'Create draft'}</button>
      </form>}
      <p className="event-footnote">{draftCount} of {data.maxDrafts} unfinished drafts. New events do not include paid invitation or planning tools.</p>
    </>}
  </EventShell>
}
