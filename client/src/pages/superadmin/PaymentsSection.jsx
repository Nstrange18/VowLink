import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { useAdminData, Loading, Failed, Empty, SectionHead, SearchBox, Segmented, Select, Pager, Chip, BackLink, Facts, AuditTrail, naira, number, shortDate, dateTime, apiError, label, PAY_KIND, PAY_STATUS } from './adminUi'
import { useReasonDialog } from './adminUi'

export default function PaymentsSection({ id, can }) {
  return id ? <PaymentDetail reference={decodeURIComponent(id)} can={can} /> : <Payments />
}

function Payments() {
  const [params, setParams] = useSearchParams()
  const view = params.get('view') || 'ledger'
  const [heldGifts, setHeldGifts] = useState(0)
  // Only a badge: if it cannot load, the page works without it.
  useEffect(() => {
    let current = true
    api.get('/admin/gifts/held').then(({ data }) => { if (current) setHeldGifts(Number(data?.held) || 0) }).catch(() => {})
    return () => { current = false }
  }, [view])
  const set = useCallback((patch) => setParams(current => { const next = new URLSearchParams(current); for (const [k, v] of Object.entries(patch)) { if (v && v !== 'all') next.set(k, v); else next.delete(k) } if (!('page' in patch)) next.delete('page'); return next }, { replace: true }), [setParams])
  return <>
    <SectionHead eyebrow="Super Admin" title="Payments" intro="Read-only view of every payment. Refunds are issued in the Paystack dashboard and recorded here; nothing on this page moves money." />
    <div className="list-toolbar sa-toolbar"><Segmented label="View" value={view} onChange={value => setParams({ view: value }, { replace: true })} options={[['ledger', 'All payments'], ['attention', 'Needs attention'], ['gifts', 'Gift commission', heldGifts]]} /></div>
    {view === 'attention' ? <Attention /> : view === 'gifts' ? <GiftCommission params={params} set={set} /> : <Ledger params={params} set={set} />}
  </>
}

function Ledger({ params, set }) {
  const get = key => params.get(key) || ''
  const query = { kind: get('kind') || 'all', status: get('status') || 'all', reference: get('reference'), from: get('from'), to: get('to'), page: Number(get('page') || 1) }
  const { data, error, loading, reload } = useAdminData('/admin/payments', { ...query, kind: query.kind === 'all' ? undefined : query.kind, status: query.status === 'all' ? undefined : query.status }, { title: 'Could not load payments' })
  return <>
    <div className="list-toolbar sa-toolbar">
      <SearchBox value={query.reference} onChange={value => set({ reference: value })} placeholder="Find by exact payment reference" />
      <div className="filter-row sa-filters">
        <Select label="Type" value={query.kind} onChange={value => set({ kind: value })} options={[['all', 'All types'], ...Object.entries(PAY_KIND)]} />
        <Select label="Status" value={query.status} onChange={value => set({ status: value })} options={[['all', 'Any'], ['success', 'Paid'], ['initialized', 'Started, not paid'], ['failed', 'Failed'], ['rejected', 'Rejected'], ['duplicate', 'Duplicate'], ['refunded', 'Refunded']]} />
        <label className="select-field sa-select"><span>From</span><input type="date" value={query.from} onChange={event => set({ from: event.target.value })} /></label>
        <label className="select-field sa-select"><span>To</span><input type="date" value={query.to} onChange={event => set({ to: event.target.value })} /></label>
      </div>
    </div>
    {!data && !error && <Loading />}
    {!data && error && <Failed retry={reload} />}
    {data && <>
      <div className="sa-tiles is-compact">
        <div className="sa-tile surface"><span className="sa-tile-copy"><small>Paid in this view</small><strong>{naira(data.totals.successNgn)}</strong><em>{number(data.totals.successCount)} payments</em></span></div>
        <div className="sa-tile surface"><span className="sa-tile-copy"><small>Failed or rejected</small><strong>{number(data.totals.failed)}</strong></span></div>
        <div className="sa-tile surface"><span className="sa-tile-copy"><small>Duplicates</small><strong>{number(data.totals.duplicate)}</strong></span></div>
      </div>
      {data.capped && <p className="sa-footnote"><Icon icon="lucide:info" aria-hidden="true" />Showing the most recent 300 of each type. Narrow the dates to see older payments.</p>}
      {data.payments.length === 0 ? <Empty icon="lucide:receipt">No payments match.</Empty> : <>
        <div className={`sa-table-wrap surface${loading ? ' is-refreshing' : ''}`}><table className="sa-table">
          <thead><tr><th scope="col">Payment</th><th scope="col">Account</th><th scope="col" className="is-num">Amount</th><th scope="col">Status</th><th scope="col">Date</th></tr></thead>
          <tbody>{data.payments.map(p => <tr key={p.reference}>
            <td><Link className="sa-row-link" to={`/super-admin/payments/${encodeURIComponent(p.reference)}`}><strong>{p.label}</strong><small>{PAY_KIND[p.kind]} · {p.reference}</small></Link></td>
            <td><Link to={`/super-admin/users/${p.userId}`}>{p.email || 'Account'}</Link></td>
            <td className="is-num">{naira(p.amountNgn)}</td>
            <td className="sa-chips"><Chip tone={PAY_STATUS[p.status]}>{label(p.status)}</Chip>{p.review && <Chip tone="is-warning">Review: {label(p.review)}</Chip>}</td>
            <td>{shortDate(p.at)}</td></tr>)}</tbody></table></div>
        <Pager page={data.page} pages={data.pages} total={data.total} noun="payments" onPage={value => set({ page: String(value) })} />
      </>}
    </>}
  </>
}

function VendorList({ title, items, empty, render }) {
  return <section className="event-panel"><h2>{title} <small>{items.length}</small></h2>
    {items.length === 0 ? <p className="event-muted">{empty}</p> : <ul className="sa-mini-list">{items.map(v => <li key={v.id}><Link to={`/super-admin/vendors/${v.id}`}>{v.businessName || 'Untitled'}</Link> · {render(v)}</li>)}</ul>}
  </section>
}

function Attention() {
  const { data, error, reload } = useAdminData('/admin/payments/attention', null, { title: 'Could not load payment issues' })
  if (!data && error) return <Failed retry={reload} />
  if (!data) return <Loading />
  return <>
    <section className="event-panel"><h2>Payment problems <small>{data.problems.length}</small></h2>
      {data.problems.length === 0 ? <p className="event-muted">No failed, duplicate or unapplied payments in the last 30 days.</p> : <div className="sa-table-wrap"><table className="sa-table">
        <thead><tr><th scope="col">Payment</th><th scope="col">Issue</th><th scope="col">Review</th><th scope="col">Date</th></tr></thead>
        <tbody>{data.problems.map(p => <tr key={p.reference}><td><Link className="sa-row-link" to={`/super-admin/payments/${encodeURIComponent(p.reference)}`}><strong>{PAY_KIND[p.kind]}</strong><small>{p.reference}</small></Link></td>
          <td><Chip tone={p.issue === 'Failed payment' ? 'is-quiet' : 'is-warning'}>{p.issue}</Chip>{p.note && <small className="sa-cell-note">{p.note}</small>}</td><td>{p.review ? label(p.review) : '—'}</td><td>{shortDate(p.at)}</td></tr>)}</tbody></table></div>}
    </section>
    <section className="event-panel"><h2>Refund reviews in progress <small>{data.refundReviews.length}</small></h2>
      {data.refundReviews.length === 0 ? <p className="event-muted">No open refund reviews.</p> : <ul className="sa-mini-list">{data.refundReviews.map(p => <li key={p.reference}><Link to={`/super-admin/payments/${encodeURIComponent(p.reference)}`}>{p.label || p.tier} · {naira(p.amountKobo / 100)}</Link> <Chip tone="is-warning">{label(p.review?.state)}</Chip> <small>{p.refund?.note}</small></li>)}</ul>}
    </section>
    <p className="sa-footnote"><Icon icon="lucide:info" aria-hidden="true" />{data.note}</p>
    <div className="sa-detail-grid">
      <VendorList title="Active free trials" items={data.vendors.trials} empty="No vendors on a free trial." render={v => `ends ${shortDate(v.trialEndsAt)}`} />
      <VendorList title="Paid listing periods" items={data.vendors.paid} empty="No paid listings." render={v => `paid through ${shortDate(v.paidThrough)}`} />
      <VendorList title="Ending within 5 days" items={data.vendors.endingSoon} empty="None ending soon." render={v => `${v.daysLeft} day${v.daysLeft === 1 ? '' : 's'} left`} />
      <VendorList title="Expired, not renewed" items={data.vendors.expired} empty="No expired listings." render={() => 'profile kept, hidden from search'} />
      <VendorList title="Free slot reserved, not started" items={data.vendors.trialAvailable} empty="None waiting." render={() => 'trial ready to start'} />
    </div>
  </>
}

const REVIEW_ACTIONS = {
  open: { label: 'Open refund review', title: 'Open a refund review?', description: 'Records that a refund was requested. No money moves.' },
  note: { label: 'Add note', title: 'Add a note to this review?', description: 'Saved in the review trail.' },
  approve_refund: { label: 'Approve refund', title: 'Approve a refund?', description: 'Records the approval. Then issue the refund yourself in the Paystack dashboard and record its reference here.', tone: 'danger' },
  close_no_refund: { label: 'Close without refund', title: 'Close without a refund?', description: 'Records the decision. No money moves.' },
}

function PaymentDetail({ reference, can }) {
  const { data, error, reload, setData } = useAdminData(`/admin/payments/${encodeURIComponent(reference)}`, null, { title: 'Could not load this payment' })
  const [ask, dialog] = useReasonDialog()
  const [refundRef, setRefundRef] = useState('')
  const [busy, setBusy] = useState(false)
  async function act(action) {
    let note = ''
    if (action !== 'record_refund') { const r = await ask({ ...REVIEW_ACTIONS[action], confirmLabel: REVIEW_ACTIONS[action].label, reasonLabel: 'Note (saved in the review trail and audit log)' }); if (r === null) return; note = r }
    setBusy(true)
    try { const response = await api.post(`/admin/payments/${encodeURIComponent(reference)}/review`, action === 'record_refund' ? { action, refundReference: refundRef.trim() } : { action, note })
      setData({ ...data, review: response.data.payment.review, audit: response.data.audit }); setRefundRef(''); toast.success('Review updated'); reload() }
    catch (err) { toast.error('Not saved', { description: apiError(err, 'Please try again.') }) }
    finally { setBusy(false) }
  }
  if (!data && error) return <><BackLink to="/super-admin/payments">All payments</BackLink><Failed retry={reload} /></>
  if (!data) return <Loading rows={3} />
  const p = data
  const state = p.review?.state
  return <>
    {dialog}
    <BackLink to="/super-admin/payments">All payments</BackLink>
    <SectionHead eyebrow={PAY_KIND[p.kind]} title={p.label} intro={p.reference}><Chip tone={PAY_STATUS[p.status]}>{label(p.status)}</Chip>{state && <Chip tone="is-warning">Review: {label(state)}</Chip>}</SectionHead>
    <div className="sa-detail-grid">
      <section className="event-panel"><h2>Payment</h2>
        <Facts items={[['Amount', naira(p.amountNgn)], p.paidAmountNgn !== null && p.paidAmountNgn !== undefined && ['Paystack received', naira(p.paidAmountNgn)], p.feeNgn ? ['Customer fee', naira(p.feeNgn)] : null,
          ['Account', <Link key="u" to={`/super-admin/users/${p.userId}`}>{p.email || 'Account'}</Link>], p.workspaceId && ['Event', <Link key="e" to={`/super-admin/events/${p.workspaceId}`}>Open event</Link>],
          ['Started', dateTime(p.createdAt)], ['Paid', dateTime(p.paidAt)], p.periodEnd && ['Listing until', shortDate(p.periodEnd)], p.activatedVia && ['Applied by', label(p.activatedVia)],
          ['Provider status', p.providerStatus || '—'], p.failureReason && ['Problem', p.failureReason]]} />
      </section>
      <section className="event-panel"><h2>Refund review</h2>
        {!p.canReview ? <p className="event-muted">{p.reviewNote}</p> : <>
          {p.refund && <p className={`sa-footnote${p.refund.eligible ? '' : ' is-muted'}`}><Icon icon={p.refund.eligible ? 'lucide:circle-check' : 'lucide:info'} aria-hidden="true" />Policy guide: {p.refund.note}</p>}
          {state && <ol className="sa-timeline">{[...(p.review.entries || [])].reverse().map((entry, i) => <li key={i}><span className="sa-timeline-dot" aria-hidden="true" /><div><p><strong>{label(entry.action)}</strong>{entry.note ? `: ${entry.note}` : ''}</p><p className="event-muted">{dateTime(entry.at)}</p></div></li>)}</ol>}
          {can('payments.review') && <div className="sa-actions">
            {(!state || state === 'closed_no_refund') && <button type="button" className="btn" disabled={busy} onClick={() => act('open')}>Open refund review</button>}
            {state === 'open' && <button type="button" className="btn is-danger-outline" disabled={busy} onClick={() => act('approve_refund')}>Approve refund</button>}
            {['open', 'refund_approved'].includes(state) && <button type="button" className="btn is-ghost" disabled={busy} onClick={() => act('close_no_refund')}>Close without refund</button>}
            {state && <button type="button" className="btn is-ghost" disabled={busy} onClick={() => act('note')}>Add note</button>}
          </div>}
          {can('payments.review') && state === 'refund_approved' && <div className="sa-inline-controls"><label className="select-field sa-select"><span>Paystack refund reference</span><input value={refundRef} onChange={event => setRefundRef(event.target.value)} /></label>
            <button type="button" className="btn is-primary" disabled={busy || refundRef.trim().length < 3} onClick={() => act('record_refund')}>Record refund</button></div>}
        </>}
      </section>
    </div>
    <section className="event-panel"><h2>Admin history</h2><AuditTrail entries={p.audit} /></section>
  </>
}

// Online cash gifts: VowLink keeps 5% on top of each gift; the couple receives the gift itself.
function GiftCommission({ params, set }) {
  const from = params.get('from') || '', to = params.get('to') || ''
  const { data, error, loading, reload } = useAdminData('/admin/gifts', { from: from || undefined, to: to || undefined }, { title: 'Could not load gift commission' })
  const owner = (row, detail) => <Link className="sa-row-link" to={`/super-admin/users/${row.ownerUserId}`}><strong>{row.kind === 'event' ? 'Event' : 'Original wedding'}</strong>{detail && <small>{detail}</small>}</Link>
  return <>
    <div className="list-toolbar sa-toolbar"><div className="filter-row sa-filters">
      <label className="select-field sa-select"><span>From</span><input type="date" value={from} onChange={event => set({ from: event.target.value, view: 'gifts' })} /></label>
      <label className="select-field sa-select"><span>To</span><input type="date" value={to} onChange={event => set({ to: event.target.value, view: 'gifts' })} /></label>
    </div></div>
    {!data && !error && <Loading />}
    {!data && error && <Failed retry={reload} />}
    {data && <div className={loading ? 'is-refreshing' : undefined} style={{ display: 'grid', gap: 'var(--space-3)' }}>
      <p className="sa-footnote"><Icon icon="lucide:info" aria-hidden="true" />Online gifts are {data.enabled ? 'on' : 'off'}{data.mode ? ` · Paystack ${data.mode} mode` : ''}. Paystack's own fee is paid by the guest and is not VowLink income. A refund is recovered from VowLink's Paystack balance first; if that is short, Paystack may take the rest from the couple's payouts.</p>
      <div className="sa-tiles is-compact">
        <div className="sa-tile surface"><span className="sa-tile-copy"><small>VowLink commission</small><strong>{naira(data.totals.commissionNgn)}</strong><em>{number(data.totals.gifts)} paid gifts</em></span></div>
        <div className="sa-tile surface"><span className="sa-tile-copy"><small>Paid to couples</small><strong>{naira(data.totals.giftsNgn)}</strong></span></div>
        <div className="sa-tile surface"><span className="sa-tile-copy"><small>Paystack fees (paid by guests)</small><strong>{naira(data.totals.paystackFeesNgn)}</strong></span></div>
        <div className="sa-tile surface"><span className="sa-tile-copy"><small>Held for checking</small><strong>{number(data.heldCount ?? data.held.length)}</strong></span></div>
      </div>
      {data.held.length > 0 && <><h3 className="sa-group-title">Held for checking</h3>
        <div className="sa-table-wrap surface"><table className="sa-table">
          <thead><tr><th scope="col">Reference</th><th scope="col">Owner</th><th scope="col" className="is-num">Gift</th><th scope="col" className="is-num">Paid</th><th scope="col">Reason</th></tr></thead>
          <tbody>{data.held.map(row => <tr key={row.reference}><td><strong>{row.reference}</strong><small>{row.mode} · {dateTime(row.paidAt)}</small></td><td>{owner(row)}</td><td className="is-num">{naira(row.giftNgn)}</td><td className="is-num">{naira(row.paidNgn)}</td><td><Chip tone="is-warning">{label(row.reason || 'check')}</Chip></td></tr>)}</tbody></table></div></>}
      <h3 className="sa-group-title">By day</h3>
      {data.byDay.length === 0 ? <Empty icon="lucide:gift">No paid gifts in this range.</Empty> : <div className="sa-table-wrap surface"><table className="sa-table">
        <thead><tr><th scope="col">Day</th><th scope="col" className="is-num">Gifts</th><th scope="col" className="is-num">To couples</th><th scope="col" className="is-num">Commission</th></tr></thead>
        <tbody>{data.byDay.map(row => <tr key={row.day}><td>{shortDate(row.day)}</td><td className="is-num">{number(row.gifts)}</td><td className="is-num">{naira(row.giftsNgn)}</td><td className="is-num">{naira(row.commissionNgn)}</td></tr>)}</tbody></table></div>}
      {data.byEvent.length > 0 && <><h3 className="sa-group-title">By event</h3>
        <div className="sa-table-wrap surface"><table className="sa-table">
          <thead><tr><th scope="col">Event</th><th scope="col" className="is-num">Gifts</th><th scope="col" className="is-num">To couple</th><th scope="col" className="is-num">Commission</th></tr></thead>
          <tbody>{data.byEvent.map(row => <tr key={`${row.kind}-${row.workspaceId || row.ownerUserId}`}><td>{owner(row, row.workspaceId ? `Workspace …${row.workspaceId.slice(-6)} · owner account` : 'Owner account')}</td><td className="is-num">{number(row.gifts)}</td><td className="is-num">{naira(row.giftsNgn)}</td><td className="is-num">{naira(row.commissionNgn)}</td></tr>)}</tbody></table></div></>}
      {data.refunded.length > 0 && <><h3 className="sa-group-title">Refunded</h3>
        <div className="sa-table-wrap surface"><table className="sa-table">
          <thead><tr><th scope="col">Reference</th><th scope="col" className="is-num">Gift</th><th scope="col" className="is-num">Refunded</th><th scope="col">Date</th></tr></thead>
          <tbody>{data.refunded.map(row => <tr key={row.reference}><td>{row.reference}</td><td className="is-num">{naira(row.giftNgn)}</td><td className="is-num">{naira(row.refundedNgn)}</td><td>{shortDate(row.refundedAt)}</td></tr>)}</tbody></table></div></>}
    </div>}
  </>
}
