import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import useErrorToast from '../../utils/useErrorToast'
import AuthenticatedEventBoundary from '../events/AuthenticatedEventBoundary'
import EventShell from '../events/EventShell'
import { useEventScope } from '../events/eventScope'
import { DialogAlert, LoadFailed, Sheet } from '../events/EventUi'
import { LISTING, STATUS, apiError, naira, shortDate } from './vendorFormat'
import '../events/eventStudio.css'
import './vendors.css'

// Vendor approval, verification and moderation for Super Admins (Milestone 4).
// A focused tool, not the full Super Admin redesign. The server enforces access.
const TABS = [['pending_review', 'Waiting'], ['changes_requested', 'Changes requested'], ['approved', 'Approved'], ['suspended', 'Suspended'], ['rejected', 'Declined'], ['reports', 'Reports']]

export default function VendorReviewPage() {
  return <AuthenticatedEventBoundary workspaceId="vendor-review"><Review /></AuthenticatedEventBoundary>
}

function Review() {
  const isCurrent = useEventScope()
  const [access, setAccess] = useState('checking')
  const [tab, setTab] = useState('pending_review')
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [open, setOpen] = useState(null)
  useErrorToast(list ? '' : error, { title: 'Could not load vendors' })
  useEffect(() => {
    let active = true
    api.get('/vendor-admin/access').then(() => { if (active && isCurrent()) setAccess('ok') }).catch(err => { if (active && isCurrent()) setAccess(err.response?.status === 403 ? 'denied' : 'error') })
    return () => { active = false }
  }, [isCurrent])
  useEffect(() => {
    if (access !== 'ok') return undefined
    let active = true
    setList(null); setError('')
    const request = tab === 'reports' ? api.get('/vendor-admin/reports') : api.get('/vendor-admin/vendors', { params: { status: tab } })
    request.then(response => { if (active && isCurrent()) setList(response.data) }).catch(err => { if (active && isCurrent()) setError(apiError(err, 'Could not load vendors.')) })
    return () => { active = false }
  }, [access, tab, refresh, isCurrent])
  const reload = useCallback(() => setRefresh(value => value + 1), [])
  if (access === 'denied') return <EventShell eyebrow="Vendor review" title="Super Admins only" description="This page is for the VowLink team. Your own events and vendor workspace are in the account menu." workspace="vendor"><Link className="btn" to="/events">Back to your events</Link></EventShell>
  return <EventShell bare workspace="review" className="vendor-review" title="Vendor review">
    <header className="masthead surface rise"><span className="masthead-mark" aria-hidden="true"><Icon icon="lucide:shield-check" /></span>
      <div><p className="eyebrow">Super Admin</p><h1>Vendor review</h1><p className="page-intro">Approve vendor profiles, tick verification checks and handle reports. Approving never charges anyone.</p></div>
      {list?.trial && <div className="masthead-meta"><span className="chip is-accent"><Icon icon="lucide:gift" aria-hidden="true" />{list.trial.left} of {list.trial.slots} free listings left</span></div>}</header>
    {access === 'checking' && <div className="event-panel event-skeleton" role="status" aria-label="Checking access"><span /><span /></div>}
    {access === 'error' && <LoadFailed title="Could not check your access" retry={() => window.location.reload()} />}
    {access === 'ok' && <>
      <div className="segmented vendor-review-tabs" role="group" aria-label="Show">{TABS.map(([key, label]) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
        {label}{key !== 'reports' && list?.totals?.[key] ? ` · ${list.totals[key]}` : ''}{key === 'reports' && list?.openReports ? ` · ${list.openReports}` : ''}</button>)}</div>
      {!list && !error && <div className="event-panel event-skeleton" role="status" aria-label="Loading"><span /><span /><span /></div>}
      {!list && error && <LoadFailed retry={reload} />}
      {list && tab !== 'reports' && (list.vendors.length === 0 ? <div className="event-panel empty-state vendor-empty"><Icon icon="lucide:inbox" aria-hidden="true" /><p>Nothing here.</p></div>
        : <ul className="vendor-review-list">{list.vendors.map(item => <li key={item.id} className="surface"><button type="button" onClick={() => setOpen(item.id)}>
          <span className="vendor-review-thumb">{item.cover ? <img src={item.cover} alt="" /> : <Icon icon="lucide:store" aria-hidden="true" />}</span>
          <span className="vendor-review-copy"><strong>{item.businessName}{item.verified && <Icon icon="lucide:badge-check" className="vendor-verified" aria-label="Verified" role="img" />}</strong>
            <small>{item.categories.join(' · ') || 'No category'} · {item.primaryCity || 'No city'}{item.submittedAt ? ` · sent ${shortDate(item.submittedAt)}` : ''}</small></span>
          <span className="vendor-review-flags">{item.openReports > 0 && <span className="chip is-danger">{item.openReports} report{item.openReports === 1 ? '' : 's'}</span>}
            {item.moderationHold && <span className="chip is-warning">On hold</span>}{item.status === 'approved' && <span className={`chip ${item.listing.live ? 'is-success' : 'is-quiet'}`}>{item.listing.live ? 'Listed' : LISTING[item.listing.state]}</span>}</span>
          <Icon icon="lucide:chevron-right" aria-hidden="true" /></button></li>)}</ul>)}
      {list && tab === 'reports' && <Reports list={list} onChanged={reload} onOpen={setOpen} />}
    </>}
    {open && <VendorDetail id={open} onClose={() => setOpen(null)} onChanged={reload} />}
  </EventShell>
}

function Reports({ list, onChanged, onOpen }) {
  const [error, setError] = useState('')
  useErrorToast(error, { title: 'Report not updated' })
  async function close(report, status) {
    try { await api.patch(`/vendor-admin/reports/${report.id}`, { status }); toast.success(status === 'resolved' ? 'Report resolved' : 'Report dismissed'); onChanged() }
    catch (err) { setError(apiError(err, 'Could not update the report.')) }
  }
  if (list.reports.length === 0) return <div className="event-panel empty-state vendor-empty"><Icon icon="lucide:shield-check" aria-hidden="true" /><p>No open reports.</p></div>
  return <ul className="vendor-report-list">{list.reports.map(report => <li key={report.id} className="event-panel">
    <header><strong>{report.reasonLabel}</strong><small>{shortDate(report.createdAt)}{report.reporterEmail ? ` · ${report.reporterEmail}` : ''}</small></header>
    <p>{report.message}</p>
    {report.vendor && <p className="event-muted">About <button type="button" className="link-button" onClick={() => onOpen(report.vendor.id)}>{report.vendor.businessName}</button>{report.vendor.moderationHold ? ' · listing on hold' : ''}</p>}
    <div className="vendor-actions"><button type="button" className="btn" onClick={() => close(report, 'resolved')}>Mark resolved</button><button type="button" className="btn is-ghost" onClick={() => close(report, 'dismissed')}>Dismiss</button></div>
  </li>)}</ul>
}

function VendorDetail({ id, onClose, onChanged }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  useEffect(() => {
    let active = true
    api.get(`/vendor-admin/vendors/${id}`).then(response => { if (active) setData(response.data) }).catch(err => { if (active) setError(apiError(err, 'Could not load this vendor.')) })
    return () => { active = false }
  }, [id])
  async function decide(action) {
    setBusy(action); setError('')
    try { const response = await api.post(`/vendor-admin/vendors/${id}/decision`, { action, note }); setData(response.data); setNote(''); onChanged()
      toast.success({ approve: 'Vendor approved', request_changes: 'Changes requested', reject: 'Vendor declined', suspend: 'Vendor suspended', reinstate: 'Vendor reinstated', release_hold: 'Listing visible again', hold: 'Listing hidden' }[action]) }
    catch (err) { setError(apiError(err, 'Could not save that decision.')) }
    finally { setBusy('') }
  }
  async function toggleCheck(key) {
    const verified = data.vendor.verification.checks.filter(check => check.key === key ? !check.verified : check.verified).map(check => check.key)
    setBusy('checks'); setError('')
    try { const response = await api.put(`/vendor-admin/vendors/${id}/checks`, { verified }); setData(response.data); onChanged() }
    catch (err) { setError(apiError(err, 'Could not save the check.')) }
    finally { setBusy('') }
  }
  const v = data?.vendor
  return <Sheet title={v?.businessName || 'Vendor'} onClose={onClose} className="vendor-detail-sheet">
    <div className="sheet-form vendor-detail">
      <DialogAlert title="Not saved">{error}</DialogAlert>
      {!data && !error && <p className="event-muted" role="status">Loading…</p>}
      {v && <>
        <p className="vendor-detail-chips"><span className={`chip ${STATUS[v.status].tone}`}><Icon icon={STATUS[v.status].icon} aria-hidden="true" />{STATUS[v.status].label}</span>
          {v.moderationHold && <span className="chip is-warning">On hold</span>}<span className={`chip ${v.listing.live ? 'is-success' : 'is-quiet'}`}>{v.listing.live ? `Listed until ${shortDate(v.listing.visibleUntil)}` : LISTING[v.listing.state]}</span></p>
        {data.owner && <p className="event-muted">Account {data.owner.email} · joined {shortDate(data.owner.joinedAt)} · {data.inquiries} inquiries</p>}
        <section><h3>Profile</h3><p><strong>{v.tagline}</strong></p><p className="vendor-description">{v.description}</p>
          <dl className="vendor-detail-facts"><div><dt>Location</dt><dd>{v.primaryCity}{v.serviceAreas.length ? `, ${v.serviceAreas.join(', ')}` : ''}</dd></div>
            <div><dt>Services</dt><dd>{v.services.join(', ') || 'None'}</dd></div><div><dt>From</dt><dd>{v.priceFromNgn !== null ? naira(v.priceFromNgn) : 'Not given'}</dd></div>
            <div><dt>Contacts</dt><dd>{[v.contacts.phone && `+${v.contacts.phone}`, v.contacts.whatsapp && `WhatsApp +${v.contacts.whatsapp}`, v.contacts.publicEmail, v.contacts.website, v.socials.instagram && `@${v.socials.instagram}`].filter(Boolean).join(' · ')}</dd></div>
            <div><dt>Packages</dt><dd>{v.packages.map(item => `${item.name}${item.priceNgn !== null ? ` (${naira(item.priceNgn)})` : ''}`).join(', ') || 'None'}</dd></div></dl>
          {v.verification.note && <blockquote className="vendor-review-note"><Icon icon="lucide:lock" aria-hidden="true" /><p><strong>Private note from vendor:</strong> {v.verification.note}</p></blockquote>}
          {v.portfolio.length > 0 && <ul className="vendor-gallery is-small">{v.portfolio.map((image, index) => <li key={image.id}><a href={image.url} target="_blank" rel="noreferrer"><img src={image.url} alt={`Portfolio ${index + 1}`} /></a></li>)}</ul>}
        </section>
        <section><h3>Verification checks</h3><p className="event-muted">Tick every check to show the Verified badge.</p>
          <ul className="vendor-checks">{v.verification.checks.map(check => <li key={check.key}><button type="button" className="chip-button is-large" aria-pressed={check.verified} disabled={Boolean(busy)} onClick={() => toggleCheck(check.key)}>
            <Icon icon={check.verified ? 'lucide:circle-check' : 'lucide:circle'} aria-hidden="true" />{check.label}</button></li>)}</ul></section>
        <section><h3>Decision</h3>
          <label className="event-form vendor-note-field">Note to the vendor<span className="event-muted">Required to request changes, decline or suspend. The vendor sees it.</span>
            <textarea rows={3} maxLength={1000} value={note} onChange={event => setNote(event.target.value)} /></label>
          <div className="vendor-actions">
            {['pending_review', 'changes_requested', 'rejected'].includes(v.status) && <button type="button" className="btn is-primary" disabled={Boolean(busy)} onClick={() => decide('approve')}>{busy === 'approve' ? 'Approving…' : 'Approve'}</button>}
            {['pending_review', 'approved'].includes(v.status) && <button type="button" className="btn" disabled={Boolean(busy) || !note.trim()} onClick={() => decide('request_changes')}>Request changes</button>}
            {['pending_review', 'approved'].includes(v.status) && <button type="button" className="btn" disabled={Boolean(busy) || !note.trim()} onClick={() => decide('reject')}>Decline</button>}
            {v.status !== 'suspended' ? <button type="button" className="btn is-ghost" disabled={Boolean(busy) || !note.trim()} onClick={() => decide('suspend')}>Suspend</button> : <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => decide('reinstate')}>Reinstate</button>}
            {v.moderationHold ? <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => decide('release_hold')}>Release hold</button>
              : v.status === 'approved' && <button type="button" className="btn is-ghost" disabled={Boolean(busy)} onClick={() => decide('hold')}>Hide while reviewing</button>}
          </div></section>
        {data.reports.length > 0 && <section><h3>Reports</h3><ul className="vendor-mini-list">{data.reports.map(report => <li key={report.id}><strong>{report.reasonLabel}</strong> · {report.status} · {shortDate(report.createdAt)}<p>{report.message}</p></li>)}</ul></section>}
        {data.payments.length > 0 && <section><h3>Payments</h3><ul className="vendor-mini-list">{data.payments.map(item => <li key={item.reference}>{naira(item.amountNgn)} · {item.status}{item.periodEnd ? ` · until ${shortDate(item.periodEnd)}` : ''}<small> {item.reference}</small></li>)}</ul></section>}
        <section><h3>Activity</h3><ul className="vendor-mini-list">{v.activity.map((item, index) => <li key={index}><time>{shortDate(item.at)}</time> · {item.by} · {item.action}{item.note ? <p>{item.note}</p> : null}</li>)}</ul></section>
      </>}
    </div>
  </Sheet>
}
