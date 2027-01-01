import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { useAdminData, Loading, Failed, Empty, SectionHead, Segmented, Select, Pager, Chip, Facts, dateTime, apiError, label } from './adminUi'

export function PlatformSection({ can = () => false }) {
  const { data, error, reload } = useAdminData('/admin/platform', null, { title: 'Could not load platform status' })
  return <>
    <SectionHead eyebrow="Super Admin" title="Platform" intro="How this server is set up: switches, connected services and scheduled jobs. Read-only: settings change on the server host, never here, and keys are never shown." />
    {!data && !error && <Loading />}
    {!data && error && <Failed retry={reload} />}
    {data && <PlatformBody data={data} />}
    {data && <LifecyclePreview can={can} />}
  </>
}

const PROVIDER_ICONS = { paystack: 'lucide:credit-card', whatsapp: 'lucide:message-circle', email: 'lucide:mail', media: 'lucide:image', ai: 'lucide:sparkles' }
const PROVIDER_USE = { paystack: 'Event plans, WhatsApp credits, vendor listings', whatsapp: 'One-Send invitations', email: 'Account, RSVP and reminder emails', media: 'Event artwork and vendor photos', ai: 'Invitation wording suggestions' }

function PlatformBody({ data }) {
  const db = data.database, env = data.environment
  const ready = data.providers.filter(p => p.configured).length
  const wa = data.templates.whatsapp
  // Things still standing between this server and a live launch, worked out
  // from what the server reports. Informational only.
  const gaps = [
    ...data.providers.filter(p => !p.configured && p.key !== 'ai').map(p => `${p.label} is not connected`),
    data.providers.find(p => p.key === 'paystack' && p.configured && p.mode === 'test') && 'Paystack is in test mode',
    ...wa.filter(t => !t.approved).map(t => `WhatsApp template ${t.name} is not approved by Meta`),
  ].filter(Boolean)
  const switches = data.flags.filter(f => 'on' in f), modes = data.flags.filter(f => !('on' in f))
  return <>
    <div className="sa-tiles sa-platform-tiles">
      <PlatformTile icon="lucide:database" label="Database" value={db.state === 'up' ? 'Up' : 'Down'} note={db.state === 'up' ? `${db.name} · ${db.latencyMs} ms` : 'Not reachable'} tone={db.state === 'up' ? 'is-success' : 'is-danger'} />
      <PlatformTile icon="lucide:server" label="Environment" value={env.production ? 'Production' : label(env.nodeEnv)} note={`Version ${env.commit} · Node ${env.node}`} />
      <PlatformTile icon="lucide:timer" label="Running for" value={env.uptimeMinutes < 120 ? `${env.uptimeMinutes} min` : `${Math.round(env.uptimeMinutes / 60)} h`} note="Since the last restart" />
      <PlatformTile icon="lucide:plug" label="Services connected" value={`${ready} of ${data.providers.length}`} note={ready === data.providers.length ? 'All connected' : 'See below'} tone={ready === data.providers.length ? 'is-success' : 'is-warning'} />
    </div>
    {gaps.length > 0 && <section className="event-panel sa-launch-gaps"><h2><Icon icon="lucide:rocket" aria-hidden="true" />Before going live <small>{gaps.length}</small></h2>
      <ul>{gaps.map(g => <li key={g}><Icon icon="lucide:circle-dashed" aria-hidden="true" />{g}</li>)}</ul></section>}
    <div className="sa-detail-grid">
      <section className="event-panel"><h2>Connected services</h2>
        <ul className="sa-service-list">{data.providers.map(p => <li key={p.key}><span className="sa-service-icon" aria-hidden="true"><Icon icon={PROVIDER_ICONS[p.key] || 'lucide:plug'} /></span>
          <span><strong>{p.label}</strong><small>{PROVIDER_USE[p.key]}{p.mode ? ` · ${label(p.mode)} mode` : ''}</small></span>
          <Chip tone={p.configured ? 'is-success' : 'is-warning'}>{p.configured ? 'Connected' : 'Not set up'}</Chip></li>)}</ul>
        <p className="sa-footnote"><Icon icon="lucide:image" aria-hidden="true" />{data.media.approvedVendorsWithoutPhotos} approved vendor{data.media.approvedVendorsWithoutPhotos === 1 ? '' : 's'} without photos. {data.media.note}</p>
      </section>
      <section className="event-panel"><h2>Feature switches</h2>
        <ul className="sa-switch-list">{switches.map(f => <li key={f.key}><span><strong>{f.label}</strong><small>{f.note || f.key}</small></span>
          <span className={`sa-state${f.on ? ' is-on' : ''}`}><span aria-hidden="true" />{f.on ? 'On' : 'Off'}</span></li>)}</ul>
        {modes.length > 0 && <dl className="sa-mode-list">{modes.map(f => <div key={f.key}><dt>{f.label}</dt><dd><Chip>{label(f.value)}</Chip></dd></div>)}</dl>}
      </section>
      <section className="event-panel"><h2>Scheduled jobs</h2>
        <ul className="sa-status-list">{data.jobs.map(j => <li key={j.name}><span><strong>{j.name}</strong>{j.note && <small>{j.note}</small>}</span><Chip tone={j.state === 'off' || j.state === 'none' ? 'is-quiet' : 'is-accent'}>{label(j.state)}</Chip></li>)}</ul>
      </section>
      <section className="event-panel"><h2>Message templates</h2>
        <ul className="sa-status-list">{wa.map(t => <li key={t.name}><span><strong>WhatsApp · {t.name}</strong><small>{t.use} · {t.language}</small></span><Chip tone={t.approved ? 'is-success' : 'is-warning'}>{t.approved ? 'Approved' : 'Awaiting Meta'}</Chip></li>)}</ul>
        <details className="sa-template-details"><summary>{data.templates.email.length} email templates, kept in code</summary>
          <ul>{data.templates.email.map(t => <li key={t.name}>{t.name}</li>)}</ul></details>
        <p className="event-muted sa-small">{data.templates.note}</p>
      </section>
    </div>
  </>
}

function PlatformTile({ icon, label: name, value, note, tone = '' }) {
  return <div className="sa-tile surface"><span className={`sa-tile-icon ${tone}`} aria-hidden="true"><Icon icon={icon} /></span>
    <span className="sa-tile-copy"><small>{name}</small><strong>{value}</strong>{note && <em>{note}</em>}</span></div>
}

export function NotificationsSection({ can }) {
  const [audience, setAudience] = useState('all')
  const { data, error, reload } = useAdminData('/admin/notifications/history', { audience: audience === 'all' ? undefined : audience }, { title: 'Could not load notification history' })
  const [busy, setBusy] = useState(false)
  async function runReminders() {
    setBusy(true)
    try { const response = await api.post('/admin/notifications/listing-reminders'); toast.success('Reminder check finished', { description: `${response.data.created} new reminders from ${response.data.checked} listings ending soon.` }); reload() }
    catch (err) { toast.error('Reminders not run', { description: apiError(err, 'Please try again.') }) }
    finally { setBusy(false) }
  }
  return <>
    <SectionHead eyebrow="Super Admin" title="Notifications" intro="In-app notices sent to organizers, vendors and admins. Delivery is in-app only for now: no email or WhatsApp is sent from here.">
      {can('notifications.manage') && <button type="button" className="btn is-primary" disabled={busy} onClick={runReminders}><Icon icon="lucide:bell-ring" aria-hidden="true" />{busy ? 'Checking…' : 'Run listing reminders'}</button>}
    </SectionHead>
    <p className="sa-footnote"><Icon icon="lucide:info" aria-hidden="true" />Listing reminders go to vendors 5 days and 1 day before their listing ends, and once when it ends. Running the check again never sends duplicates. Each person can turn kinds off on their Notifications page.</p>
    <div className="list-toolbar sa-toolbar"><Segmented label="Audience" value={audience} onChange={setAudience} options={[['all', 'Everyone'], ['vendor', 'Vendors'], ['organizer', 'Organizers'], ['admin', 'Admins']]} /></div>
    {!data && !error && <Loading />}
    {!data && error && <Failed retry={reload} />}
    {data && (data.notifications.length === 0 ? <Empty icon="lucide:bell-off">No notifications yet.</Empty> : <div className="sa-table-wrap surface"><table className="sa-table">
      <thead><tr><th scope="col">Notice</th><th scope="col">To</th><th scope="col">Delivery</th><th scope="col">Read</th><th scope="col">Sent</th></tr></thead>
      <tbody>{data.notifications.map(n => <tr key={n.id}><td><strong>{n.title}</strong><small className="sa-cell-note">{label(n.kind)}</small></td><td>{n.to}<small className="sa-cell-note">{label(n.audience)}</small></td>
        <td><Chip tone="is-success">In app</Chip>{n.delivery?.email === 'logged_locally' && <Chip>Email logged, not sent</Chip>}</td><td>{n.readAt ? dateTime(n.readAt) : 'Unread'}</td><td>{dateTime(n.createdAt)}</td></tr>)}</tbody></table></div>)}
  </>
}

const TARGET_LINK = { user: 'users', event: 'events', vendor: 'vendors', case: 'moderation', payment: 'payments' }
export function AuditSection() {
  const [params, setParams] = useSearchParams()
  const targetType = params.get('targetType') || 'all', page = Number(params.get('page') || 1)
  const { data, error, reload } = useAdminData('/admin/audit', { targetType: targetType === 'all' ? undefined : targetType, page }, { title: 'Could not load the audit log' })
  return <>
    <SectionHead eyebrow="Super Admin" title="Audit log" intro="Every admin change, who made it and why. Entries cannot be edited or deleted from the app." />
    <div className="list-toolbar sa-toolbar"><div className="filter-row sa-filters"><Select label="Record" value={targetType} onChange={value => setParams(value === 'all' ? {} : { targetType: value }, { replace: true })}
      options={[['all', 'Everything'], ['user', 'Accounts'], ['event', 'Events'], ['vendor', 'Vendors'], ['case', 'Moderation cases'], ['payment', 'Payments'], ['gift', 'Gifts'], ['notification', 'Notifications']]} /></div></div>
    {!data && !error && <Loading />}
    {!data && error && <Failed retry={reload} />}
    {data && (data.entries.length === 0 ? <Empty icon="lucide:scroll-text">No admin changes recorded yet.</Empty> : <>
      <div className="sa-table-wrap surface"><table className="sa-table">
        <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Change</th><th scope="col">Reason</th></tr></thead>
        <tbody>{data.entries.map(e => <tr key={e.id}><td>{dateTime(e.at)}</td><td>{e.actor}</td>
          <td>{TARGET_LINK[e.targetType] ? <Link to={`/super-admin/${TARGET_LINK[e.targetType]}/${encodeURIComponent(e.targetId)}`}>{e.summary}</Link> : e.summary}<small className="sa-cell-note">{e.action}</small></td>
          <td>{e.reason || '—'}</td></tr>)}</tbody></table></div>
      <Pager page={data.page} pages={data.pages} total={data.total} noun="entries" onPage={value => setParams({ ...(targetType !== 'all' ? { targetType } : {}), page: String(value) }, { replace: true })} />
    </>)}
  </>
}

// Event lifecycle job preview (Milestone 6). Previews never write; a simulated
// date only changes the preview. Running uses the real date and only sends
// notices and archives (reversible). Removal is never run from here.
const STEP_LABEL = { archive_notice: 'Archive notice', archive: 'Archive', guest_data_notice: 'Guest data notice', guest_data_cleanup_due: 'Guest data removal due', media_notice: 'Photo notice', media_cleanup_due: 'Photo removal due', deletion_requested: 'Deletion requested' }
const STEP_TONE = { archive: 'is-accent', guest_data_cleanup_due: 'is-warning', media_cleanup_due: 'is-warning', deletion_requested: 'is-danger' }
function LifecyclePreview({ can }) {
  const [at, setAt] = useState('')
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  async function preview(date = at) {
    setBusy(true)
    try { setData((await api.get('/admin/lifecycle', { params: date ? { at: date } : {} })).data) }
    catch (err) { toast.error('Preview failed', { description: apiError(err, 'Please try again.') }) }
    finally { setBusy(false) }
  }
  async function run() {
    setBusy(true)
    try { const result = (await api.post('/admin/lifecycle/run')).data; toast.success('Lifecycle run finished', { description: `${result.applied} notice${result.applied === 1 ? '' : 's'} or archive${result.applied === 1 ? '' : 's'} applied. Nothing was deleted.` }); setAt(''); await preview('') }
    catch (err) { toast.error('Run failed', { description: apiError(err, 'Please try again.') }) }
    finally { setBusy(false) }
  }
  return <section className="event-panel sa-lifecycle"><h2>Event lifecycle and retention</h2>
    <p className="event-muted">Archives completed events after 30 days and warns organizers before guest details (90 days) and photos (180 days) are due for removal. Removal itself stays in dry-run mode.</p>
    <div className="sa-actions sa-lifecycle-controls">
      <label className="select-field sa-select"><span>Preview as of</span><input type="date" value={at} onChange={event => setAt(event.target.value)} /></label>
      <button type="button" className="btn" disabled={busy} onClick={() => preview()}><Icon icon="lucide:scan-eye" aria-hidden="true" />Preview</button>
      {can('events.moderate') && <button type="button" className="btn is-primary" disabled={busy} onClick={run}><Icon icon="lucide:play" aria-hidden="true" />Send notices and archive now</button>}
    </div>
    {data && (data.steps.length === 0 ? <p className="event-muted">Nothing is due on {dateTime(data.now)}.</p> : <>
      <p className="sa-chips">{Object.entries(data.counts).map(([k, v]) => <Chip key={k} tone={STEP_TONE[k]}>{STEP_LABEL[k] || label(k)}: {v}</Chip>)}</p>
      <div className="sa-table-wrap"><table className="sa-table">
        <thead><tr><th scope="col">Event</th><th scope="col">Step</th><th scope="col">Due</th></tr></thead>
        <tbody>{data.steps.map(s => <tr key={`${s.eventId}-${s.step}`}><td><Link className="sa-row-link" to={`/super-admin/events/${s.eventId}`}><strong>{s.title}</strong><small>{label(s.state)}</small></Link></td>
          <td className="sa-chips"><Chip tone={STEP_TONE[s.step]}>{STEP_LABEL[s.step] || label(s.step)}</Chip>{s.onHold && <Chip tone="is-danger" icon="lucide:pause">On hold</Chip>}</td><td>{dateTime(s.due)}</td></tr>)}</tbody></table></div>
    </>)}
  </section>
}
