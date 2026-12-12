import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { useAdminData, useReasonDialog, Loading, Failed, Empty, SectionHead, SearchBox, Select, Pager, Chip, BackLink, Facts, AuditTrail,
  naira, number, shortDate, dateTime, apiError, label, LIFECYCLE, PAY_STATUS, TYPE_LABEL, SEVERITY } from './adminUi'
import { ComplaintButton } from './UsersSection'

const LIFECYCLES = [['all', 'Any state'], ['draft', 'Draft'], ['ready', 'Ready, not published'], ['published', 'Published'], ['completed', 'Completed'], ['original_wedding', 'Original wedding dashboards']]
const PLANS = [['all', 'Any plan'], ['free', 'Classic'], ['plus', 'Plus'], ['pro', 'Pro'], ['none', 'No plan']]

export default function EventsSection({ id, can }) {
  return id ? <EventDetail id={id} can={can} /> : <EventList />
}

function EventList() {
  const [params, setParams] = useSearchParams()
  const get = key => params.get(key) || ''
  const query = { q: get('q'), type: get('type') || 'all', lifecycle: get('lifecycle') || 'all', plan: get('plan') || 'all', restricted: get('restricted'), reported: get('reported'), page: Number(get('page') || 1) }
  const set = useCallback((patch) => setParams(current => { const next = new URLSearchParams(current); for (const [k, v] of Object.entries(patch)) { if (v && v !== 'all') next.set(k, v); else next.delete(k) } if (!('page' in patch)) next.delete('page'); return next }, { replace: true }), [setParams])
  const { data, error, loading, reload } = useAdminData('/admin/events', query, { title: 'Could not load events' })
  return <>
    <SectionHead eyebrow="Super Admin" title="Events" intro="Every event on VowLink, of every type. Guest lists stay private: you see counts, not names." />
    <div className="list-toolbar sa-toolbar">
      <SearchBox value={query.q} onChange={value => set({ q: value })} placeholder="Search by event title or owner email" />
      <div className="filter-row sa-filters">
        <Select label="Type" value={query.type} onChange={value => set({ type: value })} options={[['all', 'All types'], ...Object.entries(TYPE_LABEL)]} />
        <Select label="State" value={query.lifecycle} onChange={value => set({ lifecycle: value })} options={LIFECYCLES} />
        <Select label="Plan" value={query.plan} onChange={value => set({ plan: value })} options={PLANS} />
        <button type="button" className="filter-chip" aria-pressed={query.reported === 'true'} onClick={() => set({ reported: query.reported === 'true' ? '' : 'true' })}><Icon icon="lucide:flag" aria-hidden="true" />Reported</button>
        <button type="button" className="filter-chip" aria-pressed={query.restricted === 'true'} onClick={() => set({ restricted: query.restricted === 'true' ? '' : 'true' })}><Icon icon="lucide:shield-ban" aria-hidden="true" />Restricted</button>
      </div>
    </div>
    {!data && !error && <Loading />}
    {!data && error && <Failed retry={reload} />}
    {data && (data.events.length === 0 ? <Empty icon="lucide:calendar-search">No events match these filters.</Empty> : <>
      <div className={`sa-table-wrap surface${loading ? ' is-refreshing' : ''}`}><table className="sa-table">
        <thead><tr><th scope="col">Event</th><th scope="col">Type</th><th scope="col">Plan</th><th scope="col">State</th><th scope="col" className="is-num">Guests</th><th scope="col">Date</th></tr></thead>
        <tbody>{data.events.map(e => <tr key={e.id}>
          <td><Link to={`/super-admin/events/${e.id}`} className="sa-row-link"><strong>{e.title}</strong><small>{e.owner?.email || 'No owner'}</small></Link></td>
          <td>{TYPE_LABEL[e.type] || e.type}</td><td>{e.plan}</td>
          <td className="sa-chips"><Chip tone={LIFECYCLE[e.lifecycle]?.[1]}>{LIFECYCLE[e.lifecycle]?.[0]}</Chip>{e.restricted && <Chip tone="is-danger" icon="lucide:shield-ban">Restricted</Chip>}{e.openReports > 0 && <Chip tone="is-warning" icon="lucide:flag">{e.openReports}</Chip>}</td>
          <td className="is-num">{number(e.guests)}</td><td>{e.eventDate ? shortDate(e.eventDate) : '—'}</td>
        </tr>)}</tbody></table></div>
      <Pager page={data.page} pages={data.pages} total={data.total} noun="events" onPage={value => set({ page: String(value) })} />
    </>)}
  </>
}

function EventDetail({ id, can }) {
  const { data, error, reload, setData } = useAdminData(`/admin/events/${id}`, null, { title: 'Could not load this event' })
  const [ask, dialog] = useReasonDialog()
  const [busy, setBusy] = useState(false)
  async function restrict(restricted) {
    const reason = await ask(restricted
      ? { title: 'Restrict this event?', description: 'Its public invitation and registration pages stop working and it cannot be published. The organizer keeps all their data. You can lift this later.', confirmLabel: 'Restrict event', tone: 'danger', icon: 'lucide:shield-ban' }
      : { title: 'Lift the restriction?', description: 'Public pages work again if the event is published.', confirmLabel: 'Lift restriction', reasonRequired: false, icon: 'lucide:shield-check' })
    if (reason === null) return
    setBusy(true)
    try { const response = await api.post(`/admin/events/${id}/restriction`, { restricted, reason }); setData(response.data); toast.success(restricted ? 'Event restricted' : 'Restriction lifted') }
    catch (err) { toast.error('Not saved', { description: apiError(err, 'Please try again.') }) }
    finally { setBusy(false) }
  }
  if (!data && error) return <><BackLink to="/super-admin/events">All events</BackLink><Failed retry={reload} /></>
  if (!data) return <Loading rows={4} />
  const e = data.event
  return <>
    {dialog}
    <BackLink to="/super-admin/events">All events</BackLink>
    <SectionHead eyebrow={`${TYPE_LABEL[e.type] || e.type}${e.customCategory ? ` · ${e.customCategory}` : ''}`} title={e.title} intro={e.eventDate ? `${shortDate(e.eventDate)}${e.startTime ? ` at ${e.startTime}` : ''}${e.location ? ` · ${e.location}` : ''}` : 'No date yet'}>
      <Chip tone={LIFECYCLE[e.lifecycle]?.[1]}>{LIFECYCLE[e.lifecycle]?.[0]}</Chip>{e.restriction && <Chip tone="is-danger" icon="lucide:shield-ban">Restricted</Chip>}
    </SectionHead>
    <div className="sa-detail-grid">
      <section className="event-panel"><h2>Organizer</h2>
        {data.owner ? <Facts items={[['Account', <Link key="o" to={`/super-admin/users/${data.owner.id}`}>{data.owner.name}</Link>], ['Email', data.owner.email], ['Status', label(data.owner.status)], ['Joined', shortDate(data.owner.joinedAt)]]} /> : <p className="event-muted">Owner account not found.</p>}
      </section>
      <section className="event-panel"><h2>Plan</h2>
        {data.plan ? <Facts items={[['Plan', data.plan.label], data.plan.activatedAt && ['Activated', shortDate(data.plan.activatedAt)], ...(data.plan.upgrades || []).map((u, i) => [`Upgrade ${i + 1}`, `${u.from} → ${u.to}, ${shortDate(u.at)}`])]} /> : <p className="event-muted">No plan yet. The event cannot be published.</p>}
      </section>
      <section className="event-panel"><h2>Visibility</h2>
        <Facts items={[['Published', e.published ? 'Yes' : 'No'], ['First published', e.firstPublishedAt ? dateTime(e.firstPublishedAt) : 'Never'], ['Open registration', e.registrationOpen ? 'On' : 'Off'], ['Attendance', label(e.format)],
          e.restriction && ['Restricted', `${shortDate(e.restriction.at)}: ${e.restriction.reason}`]]} />
        {can('events.moderate') && e.dataSource === 'workspace' && <div className="sa-actions">{e.restriction
          ? <button type="button" className="btn" disabled={busy} onClick={() => restrict(false)}><Icon icon="lucide:shield-check" aria-hidden="true" />Lift restriction</button>
          : <button type="button" className="btn is-danger-outline" disabled={busy} onClick={() => restrict(true)}><Icon icon="lucide:shield-ban" aria-hidden="true" />Restrict event</button>}</div>}
      </section>
      <section className="event-panel"><h2>Guests</h2>
        <Facts items={[['Invitations', number(data.guests.invitations)], ['Seats offered', number(data.guests.seats)], ['Responded', number(data.guests.responded)], ['Checked in', number(data.guests.checkedIn)],
          ['WhatsApp sends', Object.entries(data.whatsapp).map(([k, v]) => `${label(k)} ${v}`).join(' · ') || 'None']]} />
        <p className="event-muted sa-privacy"><Icon icon="lucide:lock" aria-hidden="true" />{data.guests.note}</p>
      </section>
      <section className="event-panel"><h2>Lifecycle and retention</h2>
        <Facts items={[['Created', dateTime(e.createdAt)], ['Last changed', dateTime(e.updatedAt)], ['State', LIFECYCLE[e.lifecycle]?.[0]]]} />
        <p className="event-muted">{e.retention.policy}</p>
      </section>
    </div>
    <section className="event-panel"><h2>Payments for this event</h2>
      {data.payments.length === 0 ? <p className="event-muted">No payments.</p> : <div className="sa-table-wrap"><table className="sa-table">
        <thead><tr><th scope="col">Plan</th><th scope="col" className="is-num">Amount</th><th scope="col">Status</th><th scope="col">Date</th></tr></thead>
        <tbody>{data.payments.map(p => <tr key={p.reference}><td><Link className="sa-row-link" to={`/super-admin/payments/${encodeURIComponent(p.reference)}`}><strong>{p.label}</strong><small>{p.reference}</small></Link></td>
          <td className="is-num">{naira(p.amountNgn)}</td><td className="sa-chips"><Chip tone={PAY_STATUS[p.status]}>{label(p.status)}</Chip>{p.review && <Chip tone="is-warning">Review: {label(p.review)}</Chip>}</td><td>{shortDate(p.at)}</td></tr>)}</tbody></table></div>}
    </section>
    <section className="event-panel"><h2>Reports</h2>
      {data.cases.length === 0 ? <p className="event-muted">No reports about this event.</p> : <ul className="sa-mini-list">{data.cases.map(c => <li key={c.id}><Link to={`/super-admin/moderation/${c.id}`}>{label(c.category)}</Link> <Chip tone={SEVERITY[c.severity]}>{c.severity}</Chip> <Chip>{label(c.status)}</Chip> {c.reports} report{c.reports === 1 ? '' : 's'} · {shortDate(c.createdAt)}</li>)}</ul>}
    </section>
    {can('moderation.manage') && e.dataSource === 'workspace' && <ComplaintButton targetType="event" targetId={e.id} name="this event" />}
    <section className="event-panel"><h2>Admin history</h2><AuditTrail entries={data.audit} /></section>
  </>
}
