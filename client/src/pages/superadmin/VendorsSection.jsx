import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { useAdminData, useReasonDialog, Loading, Failed, Empty, SectionHead, SearchBox, Segmented, Chip, BackLink, Facts, AuditTrail, naira, shortDate, dateTime, apiError, label, SEVERITY } from './adminUi'
import { STATUS, LISTING } from '../vendors/vendorFormat'
import { ComplaintButton } from './UsersSection'

const TABS = [['pending_review', 'Waiting'], ['changes_requested', 'Changes requested'], ['approved', 'Approved'], ['suspended', 'Suspended'], ['rejected', 'Declined'], ['draft', 'Drafts']]

export default function VendorsSection({ id, can }) {
  return id ? <VendorDetail id={id} can={can} /> : <VendorList />
}

function VendorList() {
  const [params, setParams] = useSearchParams()
  const status = params.get('status') || 'pending_review', q = params.get('q') || ''
  const set = useCallback((patch) => setParams(current => { const next = new URLSearchParams(current); for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k) } return next }, { replace: true }), [setParams])
  const { data, error, loading, reload } = useAdminData('/admin/vendors', { status, q }, { title: 'Could not load vendors' })
  return <>
    <SectionHead eyebrow="Super Admin" title="Vendors" intro="Review vendor profiles, tick verification checks and manage listings. Approving never charges anyone.">
      {data?.trial && <Chip tone="is-accent" icon="lucide:gift">{data.trial.left} of {data.trial.slots} free listings left</Chip>}
      {data?.openReports > 0 && <Link to="/super-admin/moderation?targetType=vendor" className="chip is-danger"><Icon icon="lucide:flag" aria-hidden="true" />{data.openReports} open reports</Link>}
    </SectionHead>
    <div className="list-toolbar sa-toolbar">
      <SearchBox value={q} onChange={value => set({ q: value })} placeholder="Search by business name" />
      <Segmented label="Status" value={status} onChange={value => set({ status: value })} options={TABS.map(([key, name]) => [key, name, data?.totals?.[key]])} />
    </div>
    {!data && !error && <Loading />}
    {!data && error && <Failed retry={reload} />}
    {data && (data.vendors.length === 0 ? <Empty icon="lucide:store">No vendors with this status.</Empty>
      : <ul className={`vendor-review-list${loading ? ' is-refreshing' : ''}`}>{data.vendors.map(item => <li key={item.id} className="surface"><Link to={`/super-admin/vendors/${item.id}`}>
        <span className="vendor-review-thumb">{item.cover ? <img src={item.cover} alt="" /> : <Icon icon="lucide:store" aria-hidden="true" />}</span>
        <span className="vendor-review-copy"><strong>{item.businessName}{item.verified && <Icon icon="lucide:badge-check" className="vendor-verified" aria-label="Verified" role="img" />}</strong>
          <small>{item.categories.join(' · ') || 'No category'} · {item.primaryCity || 'No city'}{item.submittedAt ? ` · sent ${shortDate(item.submittedAt)}` : ''}</small></span>
        <span className="vendor-review-flags">{item.openReports > 0 && <Chip tone="is-danger">{item.openReports} report{item.openReports === 1 ? '' : 's'}</Chip>}
          {item.moderationHold && <Chip tone="is-warning">On hold</Chip>}{item.status === 'approved' && <Chip tone={item.listing.live ? 'is-success' : 'is-quiet'}>{item.listing.live ? 'Listed' : LISTING[item.listing.state]}</Chip>}</span>
        <Icon icon="lucide:chevron-right" aria-hidden="true" /></Link></li>)}</ul>)}
  </>
}

const DECISIONS = {
  approve: { title: 'Approve this vendor?', description: 'They can start their listing. The first 50 approved vendors get a free 30-day listing slot, reserved once. No one is charged.', confirmLabel: 'Approve', reasonRequired: false, reasonLabel: 'Internal note (optional)', icon: 'lucide:badge-check', done: 'Vendor approved' },
  request_changes: { title: 'Request changes?', description: 'The vendor sees your note and can edit and resubmit.', confirmLabel: 'Send request', reasonLabel: 'Note to the vendor (they will see it)', icon: 'lucide:message-square-warning', done: 'Changes requested' },
  reject: { title: 'Decline this vendor?', description: 'The vendor sees your note. They can fix the profile and submit again.', confirmLabel: 'Decline', tone: 'danger', reasonLabel: 'Note to the vendor (they will see it)', icon: 'lucide:circle-x', done: 'Vendor declined' },
  suspend: { title: 'Suspend this vendor?', description: 'Their profile is hidden from search and locked. Their data, payments and remaining listing time are kept.', confirmLabel: 'Suspend', tone: 'danger', reasonLabel: 'Reason the vendor will see', icon: 'lucide:ban', done: 'Vendor suspended' },
  reinstate: { title: 'Reinstate this vendor?', description: 'They return to approved (or to review if never approved).', confirmLabel: 'Reinstate', reasonRequired: false, icon: 'lucide:rotate-ccw', done: 'Vendor reinstated' },
  hold: { title: 'Hide while reviewing?', description: 'The listing disappears from search until you release it. Nothing else changes.', confirmLabel: 'Hide listing', reasonRequired: false, icon: 'lucide:eye-off', done: 'Listing hidden' },
  release_hold: { title: 'Release the hold?', description: 'The listing shows in search again if its listing time has not ended.', confirmLabel: 'Release hold', reasonRequired: false, icon: 'lucide:eye', done: 'Listing visible again' },
}

function VendorDetail({ id, can }) {
  const { data, error, reload, setData } = useAdminData(`/admin/vendors/${id}`, null, { title: 'Could not load this vendor' })
  const [ask, dialog] = useReasonDialog()
  const [busy, setBusy] = useState('')
  const review = can('vendors.review')
  async function decide(action) {
    const note = await ask(DECISIONS[action])
    if (note === null) return
    setBusy(action)
    try { const response = await api.post(`/admin/vendors/${id}/decision`, { action, note }); setData({ ...data, ...response.data }); toast.success(DECISIONS[action].done); reload() }
    catch (err) { toast.error('Not saved', { description: apiError(err, 'Please try again.') }) }
    finally { setBusy('') }
  }
  async function toggleCheck(key) {
    const verified = data.vendor.verification.checks.filter(check => check.key === key ? !check.verified : check.verified).map(check => check.key)
    setBusy('checks')
    try { const response = await api.put(`/admin/vendors/${id}/checks`, { verified }); setData({ ...data, ...response.data }) }
    catch (err) { toast.error('Check not saved', { description: apiError(err, 'Please try again.') }) }
    finally { setBusy('') }
  }
  if (!data && error) return <><BackLink to="/super-admin/vendors">All vendors</BackLink><Failed retry={reload} /></>
  if (!data) return <Loading rows={4} />
  const v = data.vendor, el = data.eligibility
  const status = STATUS[v.status] || STATUS.draft
  return <>
    {dialog}
    <BackLink to={`/super-admin/vendors?status=${v.status}`}>All vendors</BackLink>
    <SectionHead eyebrow="Vendor" title={v.businessName || 'Untitled vendor'} intro={v.tagline}>
      <Chip tone={status.tone} icon={status.icon}>{status.label}</Chip>{v.verification.verified && <Chip tone="is-success" icon="lucide:badge-check">Verified</Chip>}{v.moderationHold && <Chip tone="is-warning">On hold</Chip>}
    </SectionHead>
    <div className="sa-detail-grid">
      <VendorProfilePanel v={v} owner={data.owner} inquiries={data.inquiries} />
      <section className="event-panel"><h2>1. Verification</h2>
        <p className="event-muted">Is this a real business? Tick every check to show the Verified badge. Verification does not list the vendor or affect payment.</p>
        <ul className="vendor-checks">{v.verification.checks.map(check => <li key={check.key}><button type="button" className="chip-button is-large" aria-pressed={check.verified} disabled={!review || Boolean(busy)} onClick={() => toggleCheck(check.key)}>
          <Icon icon={check.verified ? 'lucide:circle-check' : 'lucide:circle'} aria-hidden="true" />{check.label}</button></li>)}</ul>
      </section>
      <section className="event-panel"><h2>2. Review decision</h2>
        <Facts items={[['Status', status.label], ['Submitted', shortDate(v.review.submittedAt)], ['Approved', shortDate(v.review.approvedAt)], v.review.note && ['Last note', v.review.note]]} />
        {review && <div className="sa-actions">
          {['pending_review', 'changes_requested', 'rejected'].includes(v.status) && <button type="button" className="btn is-primary" disabled={Boolean(busy)} onClick={() => decide('approve')}>Approve</button>}
          {['pending_review', 'approved'].includes(v.status) && <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => decide('request_changes')}>Request changes</button>}
          {['pending_review', 'approved'].includes(v.status) && <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => decide('reject')}>Decline</button>}
          {v.status !== 'suspended' ? <button type="button" className="btn is-danger-outline" disabled={Boolean(busy)} onClick={() => decide('suspend')}>Suspend</button> : <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => decide('reinstate')}>Reinstate</button>}
        </div>}
      </section>
      <section className="event-panel"><h2>3. Listing eligibility</h2>
        <p className="event-muted">Whether the vendor may appear in search, and on what terms. Separate from verification.</p>
        <Facts items={[['Listing', v.listing.live ? `Live until ${shortDate(v.listing.visibleUntil)} (${v.listing.daysLeft} days)` : LISTING[v.listing.state]],
          ['Free trial slot', el.trialSlot ? `Slot ${el.trialSlot} of ${el.slots}${el.trialStartedAt ? `, started ${shortDate(el.trialStartedAt)}, ends ${shortDate(el.trialEndsAt)}` : ', not started yet'}` : el.trialOfferedAt ? 'Approved after the first 50; no free slot' : 'Not offered yet (reserved on first approval)'],
          ['Paid through', el.paidThrough ? shortDate(el.paidThrough) : 'No paid period'], el.pausedAt && ['Hidden by vendor', shortDate(el.pausedAt)], ['Free slots left', `${el.slotsLeft} of ${el.slots}`]]} />
        <p className="sa-footnote"><Icon icon="lucide:info" aria-hidden="true" />{el.billing}</p>
        {review && v.status === 'approved' && <div className="sa-actions">{v.moderationHold
          ? <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => decide('release_hold')}><Icon icon="lucide:eye" aria-hidden="true" />Release hold</button>
          : <button type="button" className="btn is-ghost" disabled={Boolean(busy)} onClick={() => decide('hold')}><Icon icon="lucide:eye-off" aria-hidden="true" />Hide while reviewing</button>}</div>}
      </section>
    <section className="event-panel"><h2>Payments</h2>
      {data.payments.length === 0 ? <p className="event-muted">No listing payments.</p> : <ul className="sa-mini-list">{data.payments.map(item => <li key={item.reference}><Link to={`/super-admin/payments/${encodeURIComponent(item.reference)}`}>{naira(item.amountNgn)}</Link> · {label(item.status)}{item.periodEnd ? ` · until ${shortDate(item.periodEnd)}` : ''} <small>{item.reference}</small></li>)}</ul>}
    </section>
    </div>
    <div className="sa-detail-grid is-three">
    <section className="event-panel"><h2>Reports and cases</h2>
      {data.cases.length === 0 ? <p className="event-muted">No reports.</p> : <ul className="sa-mini-list">{data.cases.map(c => <li key={c.id}><Link to={`/super-admin/moderation/${c.id}`}>{label(c.category)}</Link> <Chip tone={SEVERITY[c.severity]}>{c.severity}</Chip> <Chip>{label(c.status)}</Chip>{c.autoHold && <Chip tone="is-warning">Automatic hold</Chip>} {c.reports} report{c.reports === 1 ? '' : 's'} · {shortDate(c.createdAt)}</li>)}</ul>}
      {can('moderation.manage') && <ComplaintButton targetType="vendor" targetId={v.id} name={v.businessName || 'this vendor'} />}
    </section>
      <section className="event-panel"><h2>Admin history</h2><AuditTrail entries={data.audit} /></section>
      <section className="event-panel"><h2>Profile activity</h2>{v.activity.length === 0 && <p className="event-muted">No profile changes yet.</p>}<ol className="sa-timeline">{v.activity.map((item, index) => <li key={index}><span className="sa-timeline-dot" aria-hidden="true" /><div><p><strong>{item.action}</strong></p><p className="event-muted">{dateTime(item.at)} · {item.by}</p>{item.note && <p className="sa-reason">“{item.note}”</p>}</div></li>)}</ol></section>
    </div>
  </>
}

// Admin view of a vendor profile: what the vendor wrote, how to reach them and
// their photos, laid out as a card rather than a long list of label rows.
function VendorProfilePanel({ v, owner, inquiries }) {
  const c = v.contacts
  const contacts = [
    c.phone && ['lucide:phone', `+${c.phone}`, `tel:+${c.phone}`],
    c.whatsapp && ['lucide:message-circle', `WhatsApp +${c.whatsapp}`, `https://wa.me/${c.whatsapp}`],
    c.publicEmail && ['lucide:mail', c.publicEmail, `mailto:${c.publicEmail}`],
    c.website && ['lucide:globe', c.website.replace(/^https?:\/\//, '').replace(/\/$/, ''), c.website],
  ].filter(Boolean)
  const places = [v.primaryCity, ...v.serviceAreas.filter(area => area !== v.primaryCity)].filter(Boolean)
  return <section className="event-panel sa-span-2 sa-vendor-profile">
    <header className="sa-vendor-profile-head">
      <h2>Profile</h2>
      {owner && <p className="event-muted"><Link to={`/super-admin/users/${owner.id}`}>{owner.email}</Link> · joined {shortDate(owner.joinedAt)} · {inquiries} inquir{inquiries === 1 ? 'y' : 'ies'}</p>}
    </header>
    <div className="sa-vendor-profile-body">
      <div className="sa-vendor-profile-main">
        <p className="sa-vendor-description">{v.description || 'No description.'}</p>
        <dl className="sa-vendor-stats">
          <div><dt>Starting price</dt><dd>{v.priceFromNgn !== null ? naira(v.priceFromNgn) : 'Not given'}</dd></div>
          <div><dt>Serves</dt><dd>{places.join(', ') || 'Not given'}</dd></div>
        </dl>
        <div className="sa-vendor-group"><h3>Services</h3>
          {v.services.length ? <ul className="sa-tag-list">{v.services.map(item => <li key={item}>{item}</li>)}</ul> : <p className="event-muted">None listed.</p>}</div>
        <div className="sa-vendor-group"><h3>Packages</h3>
          {v.packages.length ? <ul className="sa-package-list">{v.packages.map(item => <li key={item.name}><span>{item.name}</span><strong>{item.priceNgn !== null ? naira(item.priceNgn) : 'Ask'}</strong></li>)}</ul> : <p className="event-muted">None listed.</p>}</div>
      </div>
      <aside className="sa-vendor-contact">
        <h3>Contact</h3>
        {contacts.length ? <ul>{contacts.map(([icon, text, href]) => <li key={href}><Icon icon={icon} aria-hidden="true" /><a href={href} target="_blank" rel="noreferrer">{text}</a></li>)}</ul> : <p className="event-muted">No contact details.</p>}
      </aside>
    </div>
    {v.verification.note && <blockquote className="vendor-review-note"><Icon icon="lucide:lock" aria-hidden="true" /><p><strong>Private note from vendor:</strong> {v.verification.note}</p></blockquote>}
    <div className="sa-vendor-group"><h3>Portfolio <small>{v.portfolio.length} photo{v.portfolio.length === 1 ? '' : 's'}</small></h3>
      {v.portfolio.length ? <ul className="sa-portfolio">{v.portfolio.map((image, index) => <li key={image.id}><a href={image.url} target="_blank" rel="noreferrer"><img src={image.url} alt={`Portfolio ${index + 1}`} loading="lazy" /></a></li>)}</ul> : <p className="event-muted">No photos yet.</p>}</div>
  </section>
}
