import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { useAdminData, useReasonDialog, Loading, Failed, Empty, SectionHead, Segmented, Select, Pager, Chip, BackLink, Facts, AuditTrail, shortDate, dateTime, apiError, label, SEVERITY } from './adminUi'

const STATUSES = [['active', 'Open and in review'], ['open', 'Open'], ['in_review', 'In review'], ['resolved', 'Resolved'], ['dismissed', 'Dismissed'], ['all', 'All']]
const TARGET_ICON = { vendor: 'lucide:store', event: 'lucide:calendar', account: 'lucide:user' }

export default function ModerationSection({ id }) {
  return id ? <CaseDetail id={id} /> : <CaseList />
}

function CaseList() {
  const [params, setParams] = useSearchParams()
  const get = key => params.get(key) || ''
  const status = get('status') || 'active', targetType = get('targetType') || 'all', severity = get('severity') || 'all', assignee = get('assignee') || 'all', page = Number(get('page') || 1)
  const set = useCallback((patch) => setParams(current => { const next = new URLSearchParams(current); for (const [k, v] of Object.entries(patch)) { if (v && v !== 'all' && !(k === 'status' && v === 'active')) next.set(k, v); else next.delete(k) } if (!('page' in patch)) next.delete('page'); return next }, { replace: true }), [setParams])
  const { data, error, loading, reload } = useAdminData('/admin/moderation', { status: status === 'active' ? undefined : status, targetType, severity, assignee, page }, { title: 'Could not load moderation cases' })
  return <>
    <SectionHead eyebrow="Super Admin" title="Moderation" intro="One place for vendor, event and account reports. Reports about the same thing join one case. Every decision is recorded and can be reversed." />
    <div className="list-toolbar sa-toolbar">
      <Segmented label="Status" value={status} onChange={value => set({ status: value })} options={STATUSES.map(([k, n]) => [k, n, k === 'active' ? (data?.counts?.open || 0) + (data?.counts?.in_review || 0) : data?.counts?.[k]])} />
      <div className="filter-row sa-filters">
        <Select label="About" value={targetType} onChange={value => set({ targetType: value })} options={[['all', 'Everything'], ['vendor', 'Vendors'], ['event', 'Events'], ['account', 'Accounts']]} />
        <Select label="Severity" value={severity} onChange={value => set({ severity: value })} options={[['all', 'Any'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']]} />
        <Select label="Assigned" value={assignee} onChange={value => set({ assignee: value })} options={[['all', 'Anyone'], ['me', 'Me'], ['none', 'Unassigned']]} />
      </div>
    </div>
    {!data && !error && <Loading />}
    {!data && error && <Failed retry={reload} />}
    {data && (data.cases.length === 0 ? <Empty icon="lucide:shield-check">No cases match.</Empty> : <>
      <div className={`sa-table-wrap surface${loading ? ' is-refreshing' : ''}`}><table className="sa-table">
        <thead><tr><th scope="col">Case</th><th scope="col">Severity</th><th scope="col">Status</th><th scope="col" className="is-num">Reports</th><th scope="col">Assigned</th><th scope="col">Updated</th></tr></thead>
        <tbody>{data.cases.map(c => <tr key={c.id}>
          <td><Link to={`/super-admin/moderation/${c.id}`} className="sa-row-link"><strong><Icon icon={TARGET_ICON[c.targetType]} aria-hidden="true" /> {c.targetLabel || label(c.targetType)}</strong><small>{label(c.targetType)} · {c.categoryLabel}</small></Link></td>
          <td className="sa-chips"><Chip tone={SEVERITY[c.severity]}>{label(c.severity)}</Chip>{c.autoHoldAt && !c.holdClearedAt && <Chip tone="is-warning">Auto hold</Chip>}</td>
          <td><Chip tone={['open', 'in_review'].includes(c.status) ? 'is-accent' : 'is-quiet'}>{label(c.status)}</Chip></td>
          <td className="is-num">{c.reportCount}{c.severeCount ? <small> ({c.severeCount} serious)</small> : null}</td>
          <td>{c.assignee || '—'}</td><td>{shortDate(c.updatedAt)}</td>
        </tr>)}</tbody></table></div>
      <Pager page={data.page} pages={data.pages} total={data.total} noun="cases" onPage={value => set({ page: String(value) })} />
    </>)}
  </>
}

const EFFECTS = {
  vendor: [['none', 'No change to the vendor'], ['hide', 'Hide listing from search'], ['unhide', 'Make listing visible again'], ['suspend', 'Suspend vendor']],
  event: [['none', 'No change to the event'], ['hide', 'Restrict event (public pages off)'], ['unhide', 'Lift event restriction']],
  account: [['none', 'No change to the account'], ['suspend', 'Suspend account'], ['unhide', 'Reactivate account']],
}

function CaseDetail({ id }) {
  const { data, error, reload, setData } = useAdminData(`/admin/moderation/${id}`, null, { title: 'Could not load this case' })
  const staff = useAdminData('/admin/moderation/staff', null)
  const [ask, dialog] = useReasonDialog()
  const [effect, setEffect] = useState('none')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  async function act(action, extra = {}, confirm) {
    let text = note.trim()
    if (confirm) { const reason = await ask({ ...confirm, reasonLabel: 'Decision (saved in the case and the audit log)' }); if (reason === null) return; text = reason }
    setBusy(true)
    try { const response = await api.post(`/admin/moderation/${id}/actions`, { action, note: text, ...extra }); setData(response.data); setNote(''); setEffect('none'); toast.success('Case updated') }
    catch (err) { toast.error('Not saved', { description: apiError(err, 'Please try again.') }) }
    finally { setBusy(false) }
  }
  if (!data && error) return <><BackLink to="/super-admin/moderation">All cases</BackLink><Failed retry={reload} /></>
  if (!data) return <Loading rows={4} />
  const c = data.case
  const open = ['open', 'in_review'].includes(c.status)
  const effectLabel = EFFECTS[c.targetType].find(([k]) => k === effect)?.[1]
  return <>
    {dialog}
    <BackLink to="/super-admin/moderation">All cases</BackLink>
    <SectionHead eyebrow={`${label(c.targetType)} report · ${c.categoryLabel}`} title={c.targetLabel || 'Reported item'} intro={`Opened ${dateTime(c.createdAt)} · ${c.reportCount} report${c.reportCount === 1 ? '' : 's'}`}>
      <Chip tone={SEVERITY[c.severity]}>{label(c.severity)} severity</Chip><Chip tone={open ? 'is-accent' : 'is-quiet'}>{label(c.status)}</Chip>
    </SectionHead>
    <div className="sa-detail-grid">
      <section className="event-panel"><h2>Reported item</h2>
        {c.target ? <Facts items={[['Name', <Link key="t" to={c.target.link}>{c.target.name}</Link>], c.target.status && ['Status', label(c.target.status)], c.target.type && ['Event type', label(c.target.type)], c.target.email && ['Email', c.target.email],
          ['Currently hidden', c.target.hidden ? 'Yes' : 'No']]} /> : <p className="event-muted">This item no longer exists.</p>}
        {c.autoHoldAt && <p className="sa-footnote"><Icon icon="lucide:shield-alert" aria-hidden="true" />Hidden automatically on {dateTime(c.autoHoldAt)} after serious reports from two established reporters.{c.holdClearedAt ? ` Cleared by an admin on ${dateTime(c.holdClearedAt)}.` : ' Review and decide whether to keep it hidden.'}</p>}
      </section>
      <section className="event-panel"><h2>Triage</h2>
        <Facts items={[['Assigned to', c.assignee || 'Nobody'], ['Severity', label(c.severity)], c.decision && ['Decision', c.decision], c.closedAt && ['Closed', dateTime(c.closedAt)]]} />
        <div className="sa-inline-controls">
          <Select label="Assign" value={staff.data?.staff.find(s => s.email === c.assignee)?.id || ''} onChange={value => act('assign', { assigneeId: value || null })}
            options={[['', 'Nobody'], ...(staff.data?.staff || []).map(s => [s.id, s.email])]} />
          <Select label="Severity" value={c.severity} onChange={value => act('set_severity', { severity: value })} options={[['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]} />
          {c.status === 'open' && <button type="button" className="btn" disabled={busy} onClick={() => act('start_review')}>Start review</button>}
        </div>
      </section>
    </div>
    <section className="event-panel"><h2>Reports</h2>
      <ul className="sa-report-list">{c.reports.map(r => <li key={r.id}><header><strong>{r.reasonLabel}</strong>{r.severe && <Chip tone="is-danger">Serious</Chip>}<small>{dateTime(r.at)} · {r.signedIn ? 'signed-in reporter' : 'not signed in'}{r.reporterEmail ? ` · ${r.reporterEmail}` : ''}</small></header><p>{r.message}</p></li>)}</ul>
      <p className="event-muted sa-privacy"><Icon icon="lucide:lock" aria-hidden="true" />Reporters' network details are kept on the server for abuse checks and never shown.</p>
    </section>
    <section className="event-panel"><h2>{open ? 'Decide' : 'Reverse or reopen'}</h2>
      <label className="event-form sa-select">Effect on the {c.targetType}<select value={effect} onChange={event => setEffect(event.target.value)}>{EFFECTS[c.targetType].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="event-form">Internal note<textarea rows={2} maxLength={1000} value={note} onChange={event => setNote(event.target.value)} placeholder="Add a note to the case history" /></label>
      <div className="sa-actions">
        <button type="button" className="btn" disabled={busy || !note.trim()} onClick={() => act('note')}>Add note</button>
        {open && <button type="button" className="btn is-primary" disabled={busy} onClick={() => act('resolve', { effect }, { title: 'Resolve this case?', description: `Effect: ${effectLabel}. The case closes and the decision is recorded.`, confirmLabel: 'Resolve case', tone: effect === 'suspend' ? 'danger' : undefined })}>Resolve</button>}
        {open && <button type="button" className="btn is-ghost" disabled={busy} onClick={() => act('dismiss', { effect }, { title: 'Dismiss this case?', description: `Use this for reports that were not justified. Effect: ${effectLabel}.`, confirmLabel: 'Dismiss case' })}>Dismiss</button>}
        {!open && <button type="button" className="btn" disabled={busy} onClick={() => act('reopen', { effect }, { title: 'Reopen this case?', description: `It moves back to review. Effect: ${effectLabel}.`, confirmLabel: 'Reopen' })}>Reopen</button>}
        {open && effect !== 'none' && <button type="button" className="btn is-ghost" disabled={busy} onClick={() => act('note', { effect }, { title: 'Apply this now and keep the case open?', description: `Effect: ${effectLabel}.`, confirmLabel: 'Apply' })}>Apply effect only</button>}
      </div>
    </section>
    <div className="sa-detail-grid">
      <section className="event-panel"><h2>Case history</h2><ol className="sa-timeline">{c.history.map((h, i) => <li key={i}><span className="sa-timeline-dot" aria-hidden="true" /><div><p><strong>{label(h.action)}</strong>{h.note ? `: ${h.note}` : ''}</p><p className="event-muted">{dateTime(h.at)} · {h.by}</p></div></li>)}</ol></section>
      <section className="event-panel"><h2>Audit log</h2><AuditTrail entries={data.audit} /></section>
    </div>
  </>
}
