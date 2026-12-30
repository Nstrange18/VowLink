import { useCallback, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { useAdminData, useReasonDialog, Loading, Failed, Empty, SectionHead, SearchBox, Segmented, Pager, Chip, BackLink, Facts, AuditTrail,
  naira, number, shortDate, apiError, label, LIFECYCLE, PAY_KIND, PAY_STATUS, TYPE_LABEL, SEVERITY } from './adminUi'

const KINDS = [['all', 'Everyone'], ['organizers', 'Organizers'], ['vendors', 'Vendors'], ['legacy', 'Original weddings'], ['admins', 'VowLink staff'], ['suspended', 'Suspended']]
const TIERS = [['unpaid', 'Unpaid'], ['free', 'Classic'], ['plus', 'Plus'], ['pro', 'Pro']]

export default function UsersSection({ id, can }) {
  return id ? <UserDetail id={id} can={can} /> : <UserList />
}

function UserList() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') || '', kind = params.get('kind') || 'all', page = Number(params.get('page') || 1)
  const set = useCallback((patch) => setParams(current => { const next = new URLSearchParams(current); for (const [k, v] of Object.entries(patch)) { if (v && v !== 'all') next.set(k, v); else next.delete(k) } if (!('page' in patch)) next.delete('page'); return next }, { replace: true }), [setParams])
  const { data, error, loading, reload } = useAdminData('/admin/users', { q, kind, page }, { title: 'Could not load accounts' })
  return <>
    <SectionHead eyebrow="Super Admin" title="Users and organizers" intro="Search every VowLink account. Open one to see its events, payments, vendor profile and history." />
    <div className="list-toolbar sa-toolbar">
      <SearchBox value={q} onChange={value => set({ q: value })} placeholder="Search by email or name" />
      <Segmented label="Show" value={kind} onChange={value => set({ kind: value })} options={KINDS} />
    </div>
    {!data && !error && <Loading />}
    {!data && error && <Failed retry={reload} />}
    {data && (data.users.length === 0 ? <Empty icon="lucide:user-search">No accounts match.</Empty> : <>
      <div className={`sa-table-wrap surface${loading ? ' is-refreshing' : ''}`}><table className="sa-table">
        <thead><tr><th scope="col">Account</th><th scope="col">Type</th><th scope="col" className="is-num">Events</th><th scope="col">Status</th><th scope="col">Joined</th></tr></thead>
        <tbody>{data.users.map(u => <tr key={u.id}>
          <td><Link to={`/super-admin/users/${u.id}`} className="sa-row-link"><strong>{u.name}</strong><small>{u.email}</small></Link></td>
          <td className="sa-chips">{u.platform && <Chip tone="is-accent" icon="lucide:shield">Staff{u.roles.length ? `: ${u.roles.map(label).join(', ')}` : ''}</Chip>}
            {u.legacyWedding && <Chip icon="lucide:heart">Wedding · {u.legacyTier}</Chip>}{u.vendor && <Chip icon="lucide:store">Vendor · {label(u.vendor)}</Chip>}
            {!u.platform && !u.legacyWedding && !u.vendor && <Chip>{u.events ? 'Organizer' : 'Account'}</Chip>}</td>
          <td className="is-num">{number(u.events)}</td>
          <td>{u.status === 'suspended' ? <Chip tone="is-danger" icon="lucide:ban">Suspended</Chip> : <Chip tone="is-success">Active</Chip>}</td>
          <td>{shortDate(u.joinedAt)}</td>
        </tr>)}</tbody></table></div>
      <Pager page={data.page} pages={data.pages} total={data.total} noun="accounts" onPage={value => set({ page: String(value) })} />
    </>)}
  </>
}

function UserDetail({ id, can }) {
  const { data, error, reload, setData } = useAdminData(`/admin/users/${id}`, null, { title: 'Could not load this account' })
  const [ask, dialog] = useReasonDialog()
  const [busy, setBusy] = useState('')
  const [roles, setRoles] = useState(null)
  async function run(key, request, success) {
    setBusy(key)
    try { const response = await request(); setData(response.data); setRoles(null); toast.success(success) }
    catch (err) { toast.error('Not saved', { description: apiError(err, 'Please try again.') }) }
    finally { setBusy('') }
  }
  async function changeStatus(state) {
    const u = data.user
    const reason = await ask(state === 'suspended'
      ? { title: `Suspend ${u.email}?`, description: 'They will not be able to sign in, and current sessions end within an hour. Their events, guests and payments are kept. You can reactivate the account later.', confirmLabel: 'Suspend account', tone: 'danger', icon: 'lucide:user-x' }
      : { title: `Reactivate ${u.email}?`, description: 'They can sign in again straight away.', confirmLabel: 'Reactivate', reasonRequired: false, icon: 'lucide:user-check' })
    if (reason === null) return
    run('status', () => api.post(`/admin/users/${id}/status`, { state, reason }), state === 'suspended' ? 'Account suspended' : 'Account reactivated')
  }
  async function changeTier(tier) {
    const reason = await ask({ title: `Change this wedding plan to ${TIERS.find(t => t[0] === tier)[1]}?`, description: 'This changes what the couple can use straight away. No payment is taken or refunded.', confirmLabel: 'Change plan', icon: 'lucide:crown' })
    if (reason === null) return
    run('tier', () => api.put(`/admin/users/${id}/legacy-tier`, { tier, reason }), 'Wedding plan updated')
  }
  async function saveRoles() {
    const reason = await ask({ title: 'Change admin roles?', description: `New roles: ${roles.length ? roles.map(label).join(', ') : 'none'}. Access changes on their next request.`, confirmLabel: 'Save roles', tone: roles.includes('super_admin') ? 'danger' : undefined, icon: 'lucide:key-round' })
    if (reason === null) return
    run('roles', () => api.put(`/admin/users/${id}/roles`, { roles, reason }), 'Admin roles updated')
  }
  if (!data && error) return <><BackLink to="/super-admin/users">All accounts</BackLink><Failed retry={reload} /></>
  if (!data) return <Loading rows={4} />
  const u = data.user
  const editingRoles = roles ?? u.roles
  return <>
    {dialog}
    <BackLink to="/super-admin/users">All accounts</BackLink>
    <SectionHead eyebrow={u.platform ? 'VowLink staff account' : u.legacyWedding ? 'Original wedding account' : 'Account'} title={u.name} intro={u.email}>
      {u.status === 'suspended' ? <Chip tone="is-danger" icon="lucide:ban">Suspended</Chip> : <Chip tone="is-success" icon="lucide:circle-check">Active</Chip>}
    </SectionHead>
    <div className="sa-detail-grid">
      <section className="event-panel"><h2>Account</h2>
        <Facts items={[['Joined', shortDate(u.joinedAt)], ['Sign-in type', u.accountMode === 'events' ? 'Events account' : 'Original wedding account'], ['WhatsApp credits', u.whatsapp.complimentary?.total ? `${number(u.whatsapp.purchased.remaining)} purchased left (any event) · ${number(u.whatsapp.complimentary.remaining)} complimentary left (original wedding only) · ${number(u.whatsapp.used)} used` : `${number(u.whatsapp.balance)} left · ${number(u.whatsapp.used)} used`],
          u.status === 'suspended' && ['Suspended', `${shortDate(u.statusChangedAt)}: ${u.statusReason}`]]} />
        {can('users.manage') && <div className="sa-actions">{u.status === 'suspended'
          ? <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => changeStatus('active')}><Icon icon="lucide:user-check" aria-hidden="true" />Reactivate</button>
          : <button type="button" className="btn is-danger-outline" disabled={Boolean(busy)} onClick={() => changeStatus('suspended')}><Icon icon="lucide:user-x" aria-hidden="true" />Suspend account</button>}</div>}
      </section>
      {u.legacyWedding && <section className="event-panel"><h2>Original wedding</h2>
        <Facts items={[['Plan', u.legacyWedding.tierLabel], ['Wedding date', shortDate(u.legacyWedding.weddingDate)], ['Guest invitations', number(u.legacyWedding.guestInvitations)]]} />
        {can('legacy.manage') && <><p className="event-muted">Change the account-wide wedding plan. Recorded in the audit log.</p>
          <div className="segmented" role="group" aria-label="Wedding plan">{TIERS.map(([key, name]) => <button key={key} type="button" aria-pressed={u.legacyWedding.tier === key} disabled={Boolean(busy) || u.legacyWedding.tier === key} onClick={() => changeTier(key)}>{name}</button>)}</div></>}
      </section>}
      {u.platform && <section className="event-panel"><h2>Admin roles</h2>
        {can('roles.manage') ? <><ul className="sa-role-list">{data.roleOptions.map(role => <li key={role.key}><button type="button" className="chip-button is-large" aria-pressed={editingRoles.includes(role.key)} disabled={Boolean(busy)}
          onClick={() => setRoles(editingRoles.includes(role.key) ? editingRoles.filter(r => r !== role.key) : [...editingRoles, role.key])}><Icon icon={editingRoles.includes(role.key) ? 'lucide:circle-check' : 'lucide:circle'} aria-hidden="true" />{role.label}</button></li>)}</ul>
          {roles && <div className="sa-actions"><button type="button" className="btn is-primary" disabled={Boolean(busy)} onClick={saveRoles}>Save roles</button><button type="button" className="btn is-ghost" onClick={() => setRoles(null)}>Cancel</button></div>}</>
          : <p>{u.roles.map(label).join(', ') || 'No roles'}</p>}
      </section>}
      {data.vendor && <section className="event-panel"><h2>Vendor profile</h2>
        <Facts items={[['Business', <Link key="v" to={`/super-admin/vendors/${data.vendor.id}`}>{data.vendor.businessName || 'Untitled'}</Link>], ['Status', label(data.vendor.status)], ['Verified', data.vendor.verified ? 'Yes' : 'No'],
          ['Listing', data.vendor.listing.live ? `Live until ${shortDate(data.vendor.listing.visibleUntil)}` : label(data.vendor.listing.state)]]} /></section>}
    </div>
    <section className="event-panel"><h2>Events owned <small>{data.events.length}</small></h2>
      {data.events.length === 0 ? <p className="event-muted">No events.</p> : <div className="sa-table-wrap"><table className="sa-table">
        <thead><tr><th scope="col">Event</th><th scope="col">Type</th><th scope="col">Plan</th><th scope="col">State</th><th scope="col">Date</th></tr></thead>
        <tbody>{data.events.map(e => <tr key={e.id}><td><Link className="sa-row-link" to={`/super-admin/events/${e.id}`}><strong>{e.title}</strong></Link></td><td>{TYPE_LABEL[e.type] || e.type}</td>
          <td>{e.plan.startsWith('legacy:') ? `Wedding ${label(e.plan.slice(7))}` : e.plan === 'none' ? 'No plan' : { free: 'Classic', plus: 'Plus', pro: 'Pro' }[e.plan]}</td>
          <td className="sa-chips"><Chip tone={LIFECYCLE[e.lifecycle]?.[1]}>{LIFECYCLE[e.lifecycle]?.[0]}</Chip>{e.restricted && <Chip tone="is-danger">Restricted</Chip>}</td><td>{e.eventDate ? shortDate(e.eventDate) : '—'}</td></tr>)}</tbody></table></div>}
    </section>
    <section className="event-panel"><h2>Payments <small>{data.payments.length}</small></h2>
      {data.payments.length === 0 ? <p className="event-muted">No payments.</p> : <div className="sa-table-wrap"><table className="sa-table">
        <thead><tr><th scope="col">What</th><th scope="col" className="is-num">Amount</th><th scope="col">Status</th><th scope="col">Date</th></tr></thead>
        <tbody>{data.payments.map(p => <tr key={p.reference}><td><Link className="sa-row-link" to={`/super-admin/payments/${encodeURIComponent(p.reference)}`}><strong>{p.label}</strong><small>{PAY_KIND[p.kind]} · {p.reference}</small></Link></td>
          <td className="is-num">{naira(p.amountNgn)}</td><td><Chip tone={PAY_STATUS[p.status]}>{label(p.status)}</Chip>{p.review && <Chip tone="is-warning">Review: {label(p.review)}</Chip>}</td><td>{shortDate(p.at)}</td></tr>)}</tbody></table></div>}
    </section>
    {data.cases.length > 0 && <section className="event-panel"><h2>Reports about this account</h2><ul className="sa-mini-list">{data.cases.map(c => <li key={c.id}><Link to={`/super-admin/moderation/${c.id}`}>{label(c.category)}</Link> <Chip tone={SEVERITY[c.severity]}>{c.severity}</Chip> <Chip>{label(c.status)}</Chip> {shortDate(c.createdAt)}</li>)}</ul></section>}
    {can('moderation.manage') && <ComplaintButton targetType="account" targetId={u.id} name={u.name} />}
    <section className="event-panel"><h2>Admin history</h2><AuditTrail entries={data.audit} /></section>
  </>
}

// Logs a complaint that arrived by email, phone or support as a moderation case.
export function ComplaintButton({ targetType, targetId, name }) {
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ reason: targetType === 'account' ? 'billing_complaint' : 'other', message: '', reporterEmail: '' })
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const reasons = targetType === 'account' ? [['billing_complaint', 'Billing complaint'], ['account_abuse', 'Account abuse'], ['privacy', 'Privacy concern'], ['other', 'Something else']]
    : targetType === 'event' ? [['spam_event', 'Spam or fake event'], ['unsafe_event', 'Unsafe or harmful'], ['inappropriate', 'Inappropriate content'], ['privacy', 'Privacy concern'], ['other', 'Something else']]
      : [['fake_listing', 'Fake or misleading'], ['scam_pricing', 'Scam or suspicious payment'], ['wrong_photos', 'Photos are not theirs'], ['bad_contact', 'Contact details do not work'], ['inappropriate', 'Inappropriate content'], ['other', 'Something else']]
  async function submit(event) {
    event.preventDefault(); setBusy(true)
    try { const response = await api.post('/admin/moderation/complaints', { targetType, targetId, ...form }); toast.success('Complaint logged', { description: 'A moderation case is open.' }); setOpen(false)
      navigate(`/super-admin/moderation/${response.data.case.id}`) }
    catch (err) { toast.error('Not logged', { description: apiError(err, 'Please try again.') }) }
    finally { setBusy(false) }
  }
  if (!open) return <div className="sa-actions"><button type="button" className="btn is-ghost" onClick={() => setOpen(true)}><Icon icon="lucide:message-square-warning" aria-hidden="true" />Log a complaint about {name}</button></div>
  return <form className="event-panel sa-form" onSubmit={submit}><h2>Log a complaint</h2>
    <label>Category<select value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })}>{reasons.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
    <label>What was reported<textarea rows={3} maxLength={1200} required minLength={10} value={form.message} onChange={e => setForm({ ...form, message: e.target.value })} /></label>
    <label>Reporter email <small>optional</small><input type="email" value={form.reporterEmail} onChange={e => setForm({ ...form, reporterEmail: e.target.value })} /></label>
    <div className="sa-actions"><button type="submit" className="btn is-primary" disabled={busy}>{busy ? 'Saving…' : 'Open case'}</button><button type="button" className="btn is-ghost" onClick={() => setOpen(false)}>Cancel</button></div>
  </form>
}
