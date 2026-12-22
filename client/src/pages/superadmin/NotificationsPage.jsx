import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import AuthenticatedEventBoundary from '../events/AuthenticatedEventBoundary'
import EventShell from '../events/EventShell'
import { useEventScope } from '../events/eventScope'
import { LoadFailed } from '../events/EventUi'
import { hasAdminConsole, readStoredUser } from '../../utils/adminSession'
import { notificationsChanged } from '../events/NotificationBell'
import { apiError, dateTime } from './adminUi'
import '../events/eventStudio.css'
import './superAdmin.css'

// Each account's own notifications and settings (Milestone 5). In-app only.
const PREFS = [
  ['vendorInquiries', 'New vendor inquiries', 'When someone messages your vendor profile.'],
  ['listingReminders', 'Listing renewal reminders', 'Before your vendor listing ends, and when it has ended.'],
  ['vendorReview', 'Vendor review decisions', 'When VowLink approves, declines or asks for changes.'],
  ['adminAlerts', 'Admin alerts', 'VowLink staff only: new reports and vendors waiting for review.'],
]

export default function NotificationsPage() {
  return <AuthenticatedEventBoundary workspaceId="notifications"><Inbox /></AuthenticatedEventBoundary>
}

function Inbox() {
  const isCurrent = useEventScope()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let active = true
    api.get('/notifications').then(response => { if (active && isCurrent()) { setData(response.data); setError('') } }).catch(err => { if (active && isCurrent()) setError(apiError(err, 'Could not load notifications.')) })
    return () => { active = false }
  }, [isCurrent, tick])
  async function markAll() {
    try { await api.post('/notifications/read', {}); notificationsChanged(); setTick(t => t + 1) } catch (err) { toast.error('Not updated', { description: apiError(err, 'Please try again.') }) }
  }
  // Opening one counts as reading it. The page it leads to matters more than a failed update.
  function markOne(n) { if (!n.readAt) api.post('/notifications/read', { ids: [n.id] }).then(notificationsChanged).catch(() => {}) }
  async function setPref(key, value) {
    try { const response = await api.put('/notifications/preferences', { [key]: value }); setData(current => ({ ...current, prefs: response.data.prefs })); toast.success(value ? 'Turned on' : 'Turned off') }
    catch (err) { toast.error('Setting not saved', { description: apiError(err, 'Please try again.') }) }
  }
  // Admin alerts only ever go to VowLink staff, so others do not see that switch.
  const prefs = PREFS.filter(([key]) => key !== 'adminAlerts' || hasAdminConsole(readStoredUser()))
  return <EventShell bare workspace="notifications" title="Notifications" className="super-admin">
    <header className="masthead surface rise sa-masthead"><span className="masthead-mark" aria-hidden="true"><Icon icon="lucide:bell" /></span>
      <div><p className="eyebrow">Your account</p><h1>Notifications</h1><p className="page-intro">Updates about your events, vendor profile and listing. Shown here only; nothing is emailed yet.</p></div>
      {data?.unread > 0 && <div className="masthead-meta"><button type="button" className="btn" onClick={markAll}>Mark all as read</button></div>}</header>
    {!data && !error && <div className="event-panel event-skeleton" role="status" aria-label="Loading"><span /><span /></div>}
    {!data && error && <LoadFailed retry={() => setTick(t => t + 1)} />}
    {data && <div className="sa-detail-grid sa-inbox-grid">
      <section className="event-panel"><h2>Recent</h2>
        {data.notifications.length === 0 ? <p className="event-muted">No notifications yet.</p> : <ul className="sa-notice-list">{data.notifications.map(n => <li key={n.id} className={n.readAt ? '' : 'is-unread'}>
          <span className="sa-notice-dot" aria-label={n.readAt ? undefined : 'Unread'} />
          <div><p><strong>{n.title}</strong></p>{n.body && <p>{n.body}</p>}<p className="event-muted">{dateTime(n.createdAt)}{n.link && <> · <Link to={n.link} onClick={() => markOne(n)}>Open</Link></>}</p></div></li>)}</ul>}
      </section>
      <section className="event-panel"><h2>What to notify me about</h2>
        <ul className="sa-status-list">{prefs.map(([key, name, hint]) => <li key={key}><span><strong>{name}</strong><small>{hint}</small></span>
          <button type="button" role="switch" aria-checked={Boolean(data.prefs[key])} aria-label={name} className={`sa-switch${data.prefs[key] ? ' is-on' : ''}`} onClick={() => setPref(key, !data.prefs[key])}><span /></button></li>)}</ul>
      </section>
    </div>}
  </EventShell>
}
