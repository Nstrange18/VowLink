import { useCallback, useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog'
import api from '../../utils/api'
import useErrorToast from '../../utils/useErrorToast'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogFooter, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel } from '../../components/ui/alert-dialog'
import { LoadFailed } from '../events/EventUi'

export const naira = amount => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(amount || 0)
export const number = value => new Intl.NumberFormat('en-NG').format(value || 0)
export const shortDate = value => value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
export const dateTime = value => value ? new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'
export const apiError = (error, fallback) => error?.response?.data?.message || fallback
export const label = value => String(value || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())
export const TYPE_LABEL = { wedding: 'Wedding', birthday: 'Birthday', anniversary: 'Anniversary', graduation: 'Graduation', corporate: 'Corporate', conference: 'Conference', seminar: 'Seminar',
  party: 'Party', religious: 'Religious', community: 'Community', dinner: 'Dinner', social: 'Social', custom: 'Custom' }
export const LIFECYCLE = { draft: ['Draft', 'is-quiet'], ready: ['Ready, not published', 'is-quiet'], published: ['Published', 'is-success'], postponed: ['Postponed', 'is-warning'], cancelled: ['Cancelled', 'is-danger'], completed: ['Completed', 'is-accent'], archived: ['Archived', 'is-quiet'], original_wedding: ['Original wedding dashboard', 'is-accent'] }
export const PAY_STATUS = { success: 'is-success', initialized: 'is-quiet', failed: 'is-danger', rejected: 'is-danger', duplicate: 'is-warning', refunded: 'is-accent' }
export const PAY_KIND = { event_plan: 'Event plan', event_upgrade: 'Plan upgrade', whatsapp_credits: 'WhatsApp credits', vendor_listing: 'Vendor listing' }
export const SEVERITY = { high: 'is-danger', medium: 'is-warning', low: 'is-quiet' }

// Loads one admin endpoint. Errors go to a Sonner toast and a retry panel.
export function useAdminData(path, params, { title = 'Could not load this section' } = {}) {
  const [state, setState] = useState({ data: null, error: '', key: '' })
  const [tick, setTick] = useState(0)
  const key = `${path}?${JSON.stringify(params || {})}#${tick}`
  useEffect(() => {
    if (!path) return undefined
    let active = true
    api.get(path, { params }).then(response => { if (active) setState({ data: response.data, error: '', key }) })
      .catch(error => { if (active) setState(current => ({ data: current.data, error: apiError(error, 'Please try again.'), key })) })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const reload = useCallback(() => setTick(value => value + 1), [])
  const loading = state.key !== key
  useErrorToast(state.error && !loading ? state.error : '', { title })
  return { data: state.data, error: state.error, loading, reload, setData: data => setState(current => ({ ...current, data })) }
}

export function Loading({ rows = 3, label: text = 'Loading' }) {
  return <div className="event-panel event-skeleton" role="status" aria-label={text}>{Array.from({ length: rows }, (_, i) => <span key={i} />)}</div>
}
export function Failed({ retry }) { return <LoadFailed retry={retry} /> }
export function Empty({ icon = 'lucide:inbox', children }) {
  return <div className="event-panel empty-state sa-empty"><Icon icon={icon} aria-hidden="true" /><p>{children}</p></div>
}
export function Chip({ tone = 'is-quiet', icon, children }) {
  return <span className={`chip ${tone}`}>{icon && <Icon icon={icon} aria-hidden="true" />}{children}</span>
}
export function SectionHead({ eyebrow, title, intro, children }) {
  return <header className="masthead surface rise sa-masthead">
    <div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{intro && <p className="page-intro">{intro}</p>}</div>
    {children && <div className="masthead-meta">{children}</div>}
  </header>
}
export function Pager({ page, pages, total, onPage, noun = 'items' }) {
  if (!total) return null
  return <nav className="pager sa-pager" aria-label="Pages">
    <span>{number(total)} {total === 1 ? noun.replace(/(ies|s)$/, m => (m === 'ies' ? 'y' : '')) : noun} · page {page} of {pages}</span>
    <span className="sa-pager-buttons"><button type="button" className="btn is-ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}><Icon icon="lucide:chevron-left" aria-hidden="true" />Previous</button>
      <button type="button" className="btn is-ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next<Icon icon="lucide:chevron-right" aria-hidden="true" /></button></span>
  </nav>
}
export function SearchBox({ value, onChange, placeholder }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => { setDraft(value) }, [value])
  useEffect(() => { const t = setTimeout(() => { if (draft !== value) onChange(draft) }, 350); return () => clearTimeout(t) }, [draft, value, onChange])
  return <label className="search-wrap"><Icon icon="lucide:search" aria-hidden="true" /><span className="sr-only">{placeholder}</span>
    <input className="search-field" type="search" value={draft} placeholder={placeholder} onChange={event => setDraft(event.target.value)} /></label>
}
export function Select({ label: text, value, onChange, options }) {
  const id = useId()
  return <label className="select-field sa-select" htmlFor={id}><span>{text}</span>
    <select id={id} value={value} onChange={event => onChange(event.target.value)}>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
}
export function Segmented({ label: text, value, onChange, options }) {
  return <div className="segmented sa-segmented" role="group" aria-label={text}>{options.map(([key, name, count]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>
    {name}{count ? <small>{number(count)}</small> : null}</button>)}</div>
}
export function BackLink({ to, children }) {
  return <Link className="sa-back" to={to}><Icon icon="lucide:arrow-left" aria-hidden="true" />{children}</Link>
}
export function Facts({ items }) {
  return <dl className="sa-facts">{items.filter(Boolean).map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value ?? '—'}</dd></div>)}</dl>
}

// Audit history for one record, newest first.
export function AuditTrail({ entries, empty = 'No admin changes recorded yet.' }) {
  if (!entries?.length) return <p className="event-muted">{empty}</p>
  return <ol className="sa-timeline">{entries.map(entry => <li key={entry.id}>
    <span className="sa-timeline-dot" aria-hidden="true" />
    <div><p><strong>{entry.summary}</strong></p><p className="event-muted">{dateTime(entry.at)} · {entry.actor}</p>{entry.reason && <p className="sa-reason">“{entry.reason}”</p>}</div>
  </li>)}</ol>
}

// A shadcn alert dialog that asks for a reason (and, for permanent steps, a
// typed confirmation) before a sensitive change. Resolves with the reason.
export function useReasonDialog() {
  const [request, setRequest] = useState(null)
  const [reason, setReason] = useState('')
  const [typed, setTyped] = useState('')
  const ask = useCallback(options => new Promise(resolve => { setReason(''); setTyped(''); setRequest({ ...options, resolve }) }), [])
  const settle = value => { request?.resolve(value); setRequest(null) }
  const needsReason = request?.reasonRequired !== false
  const ready = (!needsReason || reason.trim().length >= 3) && (!request?.typeToConfirm || typed.trim().toLowerCase() === request.typeToConfirm.toLowerCase())
  const element = <AlertDialog open={Boolean(request)} onOpenChange={open => { if (!open) settle(null) }}>
    {request && <AlertDialogContent>
      <AlertDialogHeader>
        <span className={`vl-alert-icon${request.tone === 'danger' ? ' is-danger' : ''}`} aria-hidden="true"><Icon icon={request.icon || (request.tone === 'danger' ? 'lucide:shield-alert' : 'lucide:shield-check')} /></span>
        <AlertDialogTitle>{request.title}</AlertDialogTitle>
        <AlertDialogDescription>{request.description}</AlertDialogDescription>
      </AlertDialogHeader>
      <div className="sa-dialog-fields">
        <label>{request.reasonLabel || 'Reason (saved in the audit log)'}{!needsReason && <small> optional</small>}
          <textarea rows={3} maxLength={500} value={reason} onChange={event => setReason(event.target.value)} autoFocus /></label>
        {request.typeToConfirm && <label>Type <strong>{request.typeToConfirm}</strong> to confirm<input value={typed} onChange={event => setTyped(event.target.value)} autoComplete="off" /></label>}
      </div>
      <AlertDialogFooter>
        <AlertDialogCancel onClick={() => settle(null)}>Cancel</AlertDialogCancel>
        <AlertDialogPrimitive.Action asChild><button type="button" className={`vl-alert-button is-action${request.tone === 'danger' ? ' is-danger' : ''}`} disabled={!ready}
          onClick={event => { if (!ready) { event.preventDefault(); return } settle(reason.trim()) }}>{request.confirmLabel || 'Confirm'}</button></AlertDialogPrimitive.Action>
      </AlertDialogFooter>
    </AlertDialogContent>}
  </AlertDialog>
  return [ask, element]
}
