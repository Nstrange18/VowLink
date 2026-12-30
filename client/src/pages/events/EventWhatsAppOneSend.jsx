import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import useErrorToast from '../../utils/useErrorToast'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../../components/ui/alert-dialog'
import { initials, LoadFailed, RowMenu, Sheet } from './EventUi'
import { useEventScope } from './eventScope'
import './oneSend.css'

// WhatsApp One-Send for Pro events: purchased credits, selected guests, an
// approved event template. Outside production every send is simulated by the
// server; this page says so whenever that is the case.
// Drawn locally so it never depends on an icon service.
const WhatsAppMark = () => <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3Zm0 23.6a10.6 10.6 0 0 1-5.4-1.5l-.4-.2-3.9 1 1-3.8-.2-.4A10.6 10.6 0 1 1 16 26.6Zm5.8-7.9c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7.1a8.7 8.7 0 0 1-4.3-3.8c-.3-.6.3-.5.9-1.7.1-.2 0-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6a1.2 1.2 0 0 0-.9.4 3.6 3.6 0 0 0-1.1 2.7 6.3 6.3 0 0 0 1.3 3.3 14.4 14.4 0 0 0 5.5 4.9c2 .9 2.8 1 3.9.8a3.3 3.3 0 0 0 2.1-1.5 2.7 2.7 0 0 0 .2-1.5c-.1-.2-.3-.3-.7-.5Z"/></svg>
const naira = value => `₦${Number(value).toLocaleString('en-NG')}`
const STATUS = {
  pending: ['Sending…', 'is-accent'], dispatching: ['Sending…', 'is-accent'], accepted: ['Sent to WhatsApp', 'is-accent'], sent: ['Sent', 'is-accent'],
  delivered: ['Delivered', 'is-success'], read: ['Read', 'is-success'], failed: ['Failed', 'is-danger'], undelivered: ['Not delivered', 'is-danger'],
  unknown: ['Unconfirmed', 'is-warning'], skipped: ['Skipped', 'is-quiet'],
}
const ELIGIBILITY = { no_phone: 'No WhatsApp number', invalid_phone: 'Check number', opted_out: 'Opted out' }
const SKIP = { no_phone: 'No WhatsApp number', invalid_phone: 'Invalid number', opted_out: 'Opted out', already_sent: 'Already sent', not_found: 'Guest removed' }
const FILTERS = [['ready', 'Ready'], ['sent', 'Sent'], ['attention', 'Needs attention'], ['unreachable', 'Can’t receive'], ['all', 'All']]
const ACTIVE = ['pending', 'dispatching', 'accepted', 'sent']
const filterOf = guest => guest.eligibility === 'ready' ? (['failed', 'undelivered'].includes(guest.whatsappStatus) ? ['ready', 'attention'] : ['ready'])
  : guest.eligibility === 'already_sent' ? (guest.whatsappStatus === 'unknown' ? ['attention'] : ['sent']) : ['unreachable']

function guestChip(guest) {
  if (guest.eligibility === 'already_sent') return STATUS[guest.whatsappStatus] || STATUS.accepted
  if (guest.eligibility !== 'ready') return [ELIGIBILITY[guest.eligibility], 'is-quiet']
  if (guest.whatsappStatus === 'failed') return ['Failed · can retry', 'is-danger']
  if (guest.whatsappStatus === 'undelivered') return ['Not delivered · can retry', 'is-danger']
  return ['Ready', 'is-quiet']
}
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)))

export default function EventWhatsAppOneSend({ id }) {
  const isCurrent = useEventScope()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [params, setParams] = useSearchParams()
  const [selected, setSelected] = useState(() => new Set())
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('ready')
  const [buying, setBuying] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [activeBatch, setActiveBatch] = useState(null)
  const [details, setDetails] = useState(null)
  const refresh = useCallback(() => setReload(value => value + 1), [])
  useErrorToast(data ? '' : error, { title: 'WhatsApp invitations did not load', retry: refresh })

  useEffect(() => {
    let active = true
    api.get(`/events/${id}/whatsapp`).then(response => { if (active && isCurrent()) { setData(response.data); setError('') } })
      .catch(err => { if (active && isCurrent()) setError(err.response?.data?.message || 'Could not load WhatsApp invitations.') })
    return () => { active = false }
  }, [id, isCurrent, reload])

  // Returning from checkout: confirm the payment once, then tidy the address.
  const reference = params.get('reference') || params.get('trxref')
  const verifying = useRef('')
  useEffect(() => {
    if (!reference || verifying.current === reference) return
    verifying.current = reference
    const toastId = toast.loading('Confirming your payment…')
    api.post(`/events/${id}/whatsapp/packs/${encodeURIComponent(reference)}/verify`).then(response => {
      const { status, sends } = response.data
      if (status === 'success') toast.success(`${sends} WhatsApp credits added`, { id: toastId, description: `Balance: ${response.data.usage.remaining} credits.` })
      else if (status === 'initialized') toast.message('Payment still processing', { id: toastId, description: 'Credits appear as soon as Paystack confirms it.' })
      else toast.error('Payment not completed', { id: toastId, description: 'No credits were added and nothing was charged by VowLink.' })
      refresh()
    }).catch(err => toast.error('Could not confirm the payment', { id: toastId, description: err.response?.data?.message || 'Please refresh to check again.' }))
      .finally(() => setParams(current => { const next = new URLSearchParams(current); next.delete('reference'); next.delete('trxref'); return next }, { replace: true }))
  }, [reference, id, refresh, setParams])

  const guests = useMemo(() => data?.guests || [], [data])
  const shown = useMemo(() => {
    const text = query.trim().toLowerCase()
    return guests.filter(guest => (filter === 'all' || filterOf(guest).includes(filter)) &&
      (!text || [guest.guestName, guest.category, guest.group, guest.phoneLast4].some(value => String(value || '').toLowerCase().includes(text))))
  }, [guests, filter, query])
  const ready = useMemo(() => new Set(guests.filter(guest => guest.eligibility === 'ready').map(guest => guest.id)), [guests])
  // Selection only ever holds guests that can receive a message right now.
  const picked = useMemo(() => [...selected].filter(guestId => ready.has(guestId)), [selected, ready])
  const shownReady = shown.filter(guest => ready.has(guest.id))
  const allShown = shownReady.length > 0 && shownReady.every(guest => selected.has(guest.id))

  if (!data) return error ? <LoadFailed title="WhatsApp invitations did not load" retry={refresh} /> : <div className="event-panel event-skeleton" role="status" aria-label="Loading WhatsApp invitations"><span /><span /><span /></div>
  if (!data.access.available) return <div className="one-send"><ProRequired id={id} access={data.access} /></div>

  const usage = data.usage
  const needed = picked.length
  const short = needed > usage.remaining
  const canSend = data.published && data.publicationEnabled && data.transport !== 'unavailable'
  const toggle = guestId => setSelected(current => { const next = new Set(current); if (next.has(guestId)) next.delete(guestId); else next.add(guestId); return next })
  const firstName = guests.find(guest => guest.id === picked[0])?.guestName || guests.find(guest => ready.has(guest.id))?.guestName || 'your guest'
  async function setOptOut(guest, optedOut) {
    try {
      await api.put(`/events/${id}/whatsapp/guests/${guest.id}/opt-out`, { optedOut })
      toast.success(optedOut ? `${guest.guestName} won’t receive WhatsApp invitations` : `${guest.guestName} can receive WhatsApp invitations again`)
      setSelected(current => { const next = new Set(current); next.delete(guest.id); return next })
      refresh()
    } catch (err) { toast.error('Could not update this guest', { description: err.response?.data?.message || 'Please try again.' }) }
  }
  function sent(batch, nextUsage) {
    setActiveBatch(batch)
    setSelected(new Set())
    setData(current => ({ ...current, usage: nextUsage || current.usage }))
    refresh()
  }

  return <div className="one-send">
    {data.transport === 'live_test' && <p className="one-send-sim" role="note"><Icon icon="lucide:flask-conical" aria-hidden="true" /><span><strong>Live test.</strong> Real WhatsApp messages are sent, but only to the test numbers listed on this computer. Every other guest is refused and their credit returned.</span></p>}
    {data.transport === 'simulated' && <p className="one-send-sim" role="note"><Icon icon="lucide:flask-conical" aria-hidden="true" /><span><strong>Simulated sending.</strong> This is a test environment, so no real WhatsApp messages leave VowLink. Statuses below come from a simulator.</span></p>}

    <section className="event-panel one-send-wallet" aria-labelledby="wallet-title">
      <div className="wallet-balance">
        <span className="wallet-mark" aria-hidden="true"><WhatsAppMark /></span>
        <div><p className="event-eyebrow" id="wallet-title">WhatsApp credits</p>
          <p className="wallet-figure"><strong>{usage.remaining}</strong><span>available</span></p>
          <p className="event-muted">1 credit sends 1 invitation. Purchased credits belong to your account and are only used when WhatsApp accepts a message; failed and undelivered messages are refunded.{usage.weddingComplimentaryRemaining > 0 && ` The ${usage.weddingComplimentaryRemaining} complimentary sends from your original wedding Pro plan stay with that wedding.`}</p></div>
      </div>
      <div className="wallet-actions">
        <button type="button" className="event-primary" onClick={() => setBuying(true)} disabled={!data.checkoutConfigured}><Icon icon="lucide:plus" aria-hidden="true" />Buy credits</button>
        <dl className="wallet-stats"><div><dt>Purchased</dt><dd>{usage.extra}</dd></div><div><dt>Used</dt><dd>{usage.used}</dd></div></dl>
      </div>
    </section>

    {data.transport === 'unavailable' && <p className="event-notice">One-Send for events is not switched on yet. You can still share invitations manually from <Link to={`/events/${id}/guests`}>Guest management</Link>.</p>}
    {!(data.published && data.publicationEnabled) && <p className="event-notice">Publish this event’s invitation first, so every message carries a working guest link. <Link to={`/events/${id}/invitation`}>Open the invitation builder</Link></p>}

    {activeBatch && <BatchProgress id={id} batch={activeBatch} onChange={setActiveBatch} onDone={refresh} onClose={() => setActiveBatch(null)} />}

    <div className="one-send-grid">
      <section className="event-panel one-send-recipients" aria-labelledby="recipients-title">
        <div className="event-section-heading"><div><h2 id="recipients-title">Choose recipients</h2>
          <p className="event-muted">{ready.size} of {guests.length} guests can receive a WhatsApp invitation now.</p></div></div>
        {guests.length === 0 ? <div className="empty-state one-send-empty"><Icon icon="lucide:users" aria-hidden="true" /><h3>No guests yet</h3><p className="event-muted">Add guests with a WhatsApp number, then come back to send.</p><Link className="btn" to={`/events/${id}/guests`}>Go to guest management</Link></div> : <>
          <div className="filter-row" role="search" aria-label="Recipients">
            <label className="search-wrap"><Icon icon="lucide:search" aria-hidden="true" /><input type="search" className="search-field" aria-label="Search recipients" placeholder="Search name, group or last digits" value={query} onChange={event => setQuery(event.target.value)} /></label>
          </div>
          <div className="list-head">
            <div className="list-head-left">
              {shownReady.length > 0 && <label className="select-all"><input type="checkbox" checked={allShown} onChange={() => setSelected(current => { const next = new Set(current); shownReady.forEach(guest => allShown ? next.delete(guest.id) : next.add(guest.id)); return next })} aria-label={allShown ? 'Clear shown guests' : 'Select all ready guests shown'} /></label>}
              <span className="list-count">{picked.length ? `${picked.length} selected` : `${shown.length} shown`}</span>
              {picked.length > 0 && <button type="button" className="text-button" onClick={() => setSelected(new Set())}>Clear</button>}
            </div>
            <div className="segmented" role="group" aria-label="Filter recipients">{FILTERS.map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}<small>{key === 'all' ? guests.length : guests.filter(guest => filterOf(guest).includes(key)).length}</small></button>)}</div>
          </div>
          {shown.length === 0 ? <p className="event-notice" role="status">{filter === 'ready' && !query ? 'Everyone who can receive a WhatsApp invitation already has one. Check the Sent tab for statuses.' : 'No guests match.'} {(query || filter !== 'all') && <button type="button" className="text-button" onClick={() => { setQuery(''); setFilter('all') }}>Show everyone</button>}</p>
            : <ul className="event-guest-list one-send-list">{shown.map(guest => {
              const [label, tone] = guestChip(guest)
              const selectable = ready.has(guest.id)
              return <li key={guest.id} className={`event-panel guest-row${selected.has(guest.id) && selectable ? ' is-selected' : ''}${selectable ? '' : ' is-muted'}`}>
                <label className="avatar guest-pick" title={selectable ? `Select ${guest.guestName}` : `${guest.guestName} can’t be selected`}>
                  <input type="checkbox" disabled={!selectable} checked={selectable && selected.has(guest.id)} onChange={() => toggle(guest.id)} aria-label={`Select ${guest.guestName}`} />
                  <span className="guest-initials" aria-hidden="true">{initials(guest.guestName)}</span><Icon icon="lucide:check" className="guest-tick" aria-hidden="true" /></label>
                <div className="guest-copy"><h3>{guest.guestName}</h3>
                  <p className="event-muted">{[guest.category, guest.group, guest.phoneLast4 ? `WhatsApp ··· ${guest.phoneLast4}` : ''].filter(Boolean).join(' · ') || 'No details'}</p></div>
                <span className={`chip ${tone}`}><span className="chip-dot" aria-hidden="true" />{label}</span>
                <div className="event-guest-actions">
                  <RowMenu label={`More actions for ${guest.guestName}`}>
                    {guest.optedOut ? <button type="button" onClick={() => setOptOut(guest, false)}><Icon icon="lucide:message-circle" aria-hidden="true" />Allow WhatsApp again</button>
                      : <button type="button" onClick={() => setOptOut(guest, true)}><Icon icon="lucide:message-circle-off" aria-hidden="true" />Mark as opted out</button>}
                    <Link to={`/events/${id}/guests`}><Icon icon="lucide:pencil" aria-hidden="true" />Edit number in guest list</Link>
                  </RowMenu>
                </div>
              </li>
            })}</ul>}
        </>}
      </section>

      <aside className="one-send-side">
        <MessagePreview preview={data.preview} guestName={firstName} />
      </aside>
    </div>

    <SendBar needed={needed} usage={usage} short={short} disabled={!canSend || needed === 0 || short} onBuy={() => setBuying(true)} onReview={() => setReviewing(true)} />

    <History id={id} batches={data.batches} onOpen={setDetails} />

    {buying && <BuyCredits id={id} packs={data.packs} onClose={() => setBuying(false)} />}
    <ConfirmSend open={reviewing} onOpenChange={setReviewing} id={id} guestIds={picked} needed={needed} usage={usage} simulated={data.transport === 'simulated'} preview={data.preview} firstName={firstName} onSent={sent} onShort={() => { setReviewing(false); refresh() }} />
    {details && <BatchDetails id={id} batchId={details} onClose={() => setDetails(null)} />}
  </div>
}

function ProRequired({ id, access }) {
  const upgrade = access.reason === 'upgrade_required'
  return <section className="event-panel one-send-locked" aria-labelledby="pro-title">
    <span className="wallet-mark" aria-hidden="true"><WhatsAppMark /></span>
    <div>
      <p className="event-eyebrow">Pro feature</p>
      <h2 id="pro-title">Send every invitation in one go with WhatsApp One-Send</h2>
      <p className="event-muted">{upgrade ? 'This event’s plan doesn’t include One-Send.' : 'Activate the Pro plan for this event to use One-Send.'} Pro events send personalised WhatsApp invitations to the guests you choose, using send credits you buy separately (the plan includes none). You’ll see delivery statuses for each guest.</p>
      <ul className="one-send-perks">
        <li><Icon icon="lucide:check" aria-hidden="true" />Manual WhatsApp sharing stays free on every plan</li>
        <li><Icon icon="lucide:check" aria-hidden="true" />Credits are only used when WhatsApp accepts a message</li>
        <li><Icon icon="lucide:check" aria-hidden="true" />Each guest gets their own invitation link</li>
      </ul>
      <div className="empty-actions"><Link className="event-primary event-inline-cta" to={`/events/${id}/plan`}><Icon icon="lucide:sparkles" aria-hidden="true" />{upgrade ? 'Upgrade to Pro' : 'Compare plans'}</Link>
        <Link className="btn" to={`/events/${id}/guests`}>Share manually</Link></div>
    </div>
  </section>
}

function MessagePreview({ preview, guestName }) {
  const text = preview.text.replace('{guest}', guestName)
  return <section className="event-panel one-send-preview" aria-labelledby="preview-title">
    <div className="event-section-heading"><div><h2 id="preview-title">Message preview</h2><p className="event-muted">Personalised for each guest. Shown for {guestName}.</p></div></div>
    <div className="wa-phone">
      <div className="wa-chat-head"><img src="/vowlink-mark.webp" alt="" /><div><strong>VowLink</strong><small>Business account</small></div></div>
      <div className="wa-chat">
        <div className="wa-bubble">
          <div className="wa-media">{preview.photoUrl ? <img src={preview.photoUrl} alt="" /> : <img src="/vowlink-mark.webp" alt="" className="is-logo" />}</div>
          <p>{text.split('\n\n').map((part, index) => <span key={index}>{part}</span>)}</p>
          <small className="wa-footer">{preview.footer}</small>
          <span className="wa-button"><Icon icon="lucide:external-link" aria-hidden="true" />{preview.buttonLabel}</span>
        </div>
      </div>
    </div>
    <p className="event-muted one-send-link-note"><Icon icon="lucide:link" aria-hidden="true" />The button opens that guest’s own invitation, so replies land on the right person.</p>
  </section>
}

function SendBar({ needed, usage, short, disabled, onBuy, onReview }) {
  return <div className={`one-send-bar${needed ? ' is-active' : ''}${short ? ' is-short' : ''}`} role="region" aria-label="Send summary">
    <div className="one-send-bar-copy">
      <strong>{needed ? `${needed} guest${needed === 1 ? '' : 's'} selected` : 'Select guests to send'}</strong>
      <span>{short ? <><Icon icon="lucide:alert-triangle" aria-hidden="true" />Needs {needed} credits · you have {usage.remaining}</> : needed ? `Uses ${needed} credit${needed === 1 ? '' : 's'} · ${usage.remaining - needed} left after sending` : `${usage.remaining} credits available`}</span>
    </div>
    {short ? <button type="button" className="event-primary" onClick={onBuy}><Icon icon="lucide:plus" aria-hidden="true" />Buy credits</button>
      : <button type="button" className="event-primary" disabled={disabled} onClick={onReview}><Icon icon="lucide:send" aria-hidden="true" />{needed ? 'Review and send' : 'Send'}</button>}
  </div>
}

function ConfirmSend({ open, onOpenChange, id, guestIds, needed, usage, simulated, preview, firstName, onSent, onShort }) {
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  // One key per review: a double click or retry of the same confirmation can
  // only ever create one send on the server.
  const key = useRef(newKey())
  useEffect(() => { if (open) { setConsent(false); key.current = newKey() } }, [open])
  async function send(event) {
    event.preventDefault()
    if (busy || !consent) return
    setBusy(true)
    try {
      const response = await api.post(`/events/${id}/whatsapp/batches`, { guestIds, idempotencyKey: key.current, consent: true })
      toast.success(response.data.replay ? 'This send was already started' : `Sending ${needed} WhatsApp invitation${needed === 1 ? '' : 's'}`, { description: simulated ? 'Simulated: no real messages leave VowLink.' : 'Statuses update as WhatsApp reports them.' })
      onOpenChange(false)
      onSent(response.data.batch, response.data.usage)
    } catch (err) {
      const code = err.response?.data?.code
      toast.error(code === 'INSUFFICIENT_CREDITS' ? 'Not enough WhatsApp credits' : code === 'NO_ELIGIBLE_GUESTS' ? 'Nothing to send' : 'Invitations not sent', { description: err.response?.data?.message || 'Nothing was sent or charged. Please try again.' })
      if (['INSUFFICIENT_CREDITS', 'NO_ELIGIBLE_GUESTS'].includes(code)) onShort()
    } finally { setBusy(false) }
  }
  return <AlertDialog open={open} onOpenChange={value => { if (!busy) onOpenChange(value) }}>
    {open && <AlertDialogContent className="one-send-confirm">
      <form onSubmit={send}>
        <AlertDialogHeader>
          <span className="vl-alert-icon" aria-hidden="true"><Icon icon="lucide:send" /></span>
          <AlertDialogTitle>Send {needed} WhatsApp invitation{needed === 1 ? '' : 's'}?</AlertDialogTitle>
          <AlertDialogDescription>Each guest receives their own invitation link. This can’t be undone once WhatsApp accepts the messages.</AlertDialogDescription>
        </AlertDialogHeader>
        <dl className="confirm-summary">
          <div><dt>Recipients</dt><dd>{needed}</dd></div>
          <div><dt>Credits used</dt><dd>{needed}</dd></div>
          <div><dt>Balance after</dt><dd>{usage.remaining - needed}</dd></div>
        </dl>
        <p className="confirm-preview"><Icon icon="lucide:message-square-text" aria-hidden="true" /><span>“{preview.text.replace('{guest}', firstName).split('\n\n')[0].replace(/\.$/, '')}…”</span></p>
        {simulated && <p className="confirm-sim"><Icon icon="lucide:flask-conical" aria-hidden="true" />Simulated: nothing is delivered to real phones.</p>}
        <label className="confirm-consent"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /><span>These guests agreed to receive WhatsApp messages about this event from me.</span></label>
        <AlertDialogFooter>
          <AlertDialogCancel type="button" disabled={busy}>Cancel</AlertDialogCancel>
          <button type="submit" className="vl-alert-button is-action" disabled={!consent || busy}>{busy ? 'Starting…' : `Send ${needed} invitation${needed === 1 ? '' : 's'}`}</button>
        </AlertDialogFooter>
      </form>
    </AlertDialogContent>}
  </AlertDialog>
}

function outcome(counts) {
  const delivered = counts.delivered + counts.read
  return [[`${counts.accepted + counts.sent + delivered}`, 'sent'], [`${delivered}`, 'delivered'], ...(counts.read ? [[`${counts.read}`, 'read']] : []),
    ...(counts.failed + counts.undelivered ? [[`${counts.failed + counts.undelivered}`, 'failed']] : []), ...(counts.unknown ? [[`${counts.unknown}`, 'unconfirmed']] : []),
    ...(counts.skipped ? [[`${counts.skipped}`, 'skipped']] : [])]
}

function BatchProgress({ id, batch, onChange, onDone, onClose }) {
  const settled = useRef(0)
  useEffect(() => {
    let stop = false
    let timer
    async function poll() {
      try {
        const response = await api.get(`/events/${id}/whatsapp/batches/${batch.id}`)
        if (stop) return
        onChange(response.data.batch)
        const b = response.data.batch
        const moving = b.status === 'processing' || b.sends.some(send => ACTIVE.includes(send.status))
        if (b.status === 'completed') settled.current += 1
        if (settled.current === 1) onDone()
        // Keep listening briefly after dispatch for delivery reports.
        if (moving && settled.current < 20) timer = setTimeout(poll, 1200)
        else onDone()
      } catch { if (!stop) timer = setTimeout(poll, 3000) }
    }
    timer = setTimeout(poll, 600)
    return () => { stop = true; clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, batch.id])
  const c = batch.counts
  const toSend = c.total - c.skipped
  const done = toSend - c.pending
  const percent = toSend ? Math.round((done / toSend) * 100) : 100
  return <section className="event-panel one-send-progress" aria-labelledby="progress-title" aria-live="polite">
    <div className="progress-head">
      <div><p className="event-eyebrow">{batch.status === 'completed' ? 'Send complete' : 'Sending now'}</p>
        <h2 id="progress-title">{batch.status === 'completed' ? `${c.delivered + c.read} of ${toSend} delivered${c.accepted + c.sent ? ' so far' : ''}` : `Sending ${toSend} invitations…`}</h2></div>
      <button type="button" className="icon-button" aria-label="Hide progress" onClick={onClose}><Icon icon="lucide:x" aria-hidden="true" /></button>
    </div>
    <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Send progress"><span style={{ width: `${percent}%` }} /></div>
    <ul className="outcome-chips">{outcome(c).map(([value, label]) => <li key={label} className={`outcome is-${label}`}><strong>{value}</strong>{label}</li>)}</ul>
    {(c.failed + c.undelivered > 0 || c.unknown > 0) && <p className="event-muted progress-note">{c.failed + c.undelivered > 0 ? 'Credits for failed and undelivered messages are returned automatically; you can send to those guests again. ' : ''}{c.unknown > 0 ? 'Unconfirmed messages are never resent automatically and their credit stays on hold. Check with those guests first.' : ''}</p>}
    <ul className="progress-list">{batch.sends.map(send => {
      const [label, tone] = send.status === 'skipped' ? [SKIP[send.skipReason] || 'Skipped', 'is-quiet'] : STATUS[send.status]
      return <li key={send.id}><span className="guest-initials" aria-hidden="true">{initials(send.guestName)}</span><span className="progress-name">{send.guestName}{send.phoneLast4 && <small>··· {send.phoneLast4}</small>}</span><span className={`chip ${tone}`}><span className="chip-dot" aria-hidden="true" />{label}</span></li>
    })}</ul>
  </section>
}

function History({ id, batches, onOpen }) {
  return <section className="event-panel one-send-history" aria-labelledby="history-title">
    <div className="event-section-heading"><div><h2 id="history-title">Send history</h2><p className="event-muted">Every One-Send from this event, with live statuses.</p></div></div>
    {batches.length === 0 ? <div className="empty-state one-send-empty"><Icon icon="lucide:history" aria-hidden="true" /><h3>No sends yet</h3><p className="event-muted">Your first One-Send will appear here with each guest’s status.</p></div>
      : <ul className="history-list">{batches.map(batch => <li key={batch.id}>
        <div className="history-when"><strong>{new Date(batch.createdAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</strong>
          <span>{batch.status === 'rejected' ? 'Not sent' : `${batch.counts.total - batch.counts.skipped} invitation${batch.counts.total - batch.counts.skipped === 1 ? '' : 's'}`}{batch.transport === 'simulated' ? ' · simulated' : ''}</span></div>
        {batch.status === 'rejected' ? <p className="event-muted history-rejected">Nothing was sent or charged.</p> : <ul className="outcome-chips is-compact">{outcome(batch.counts).map(([value, label]) => <li key={label} className={`outcome is-${label}`}><strong>{value}</strong>{label}</li>)}</ul>}
        <button type="button" className="btn is-small" onClick={() => onOpen(batch.id)} aria-label={`View details of the send on ${new Date(batch.createdAt).toLocaleString()}`}>Details</button>
      </li>)}</ul>}
    <p className="event-muted history-foot">Need help with a status? <Link to={`/events/${id}/guests`}>Guest management</Link> shows every guest’s RSVP.</p>
  </section>
}

function BatchDetails({ id, batchId, onClose }) {
  const [batch, setBatch] = useState(null)
  useEffect(() => {
    api.get(`/events/${id}/whatsapp/batches/${batchId}`).then(response => setBatch(response.data.batch))
      .catch(err => { toast.error('Could not load this send', { description: err.response?.data?.message || 'Please try again.' }); onClose() })
  }, [id, batchId, onClose])
  return <Sheet title="Send details" onClose={onClose} className="sheet-wide"><div className="sheet-form one-send-sheet">
    {!batch ? <p role="status" className="event-muted">Loading…</p> : <>
      <ul className="outcome-chips">{outcome(batch.counts).map(([value, label]) => <li key={label} className={`outcome is-${label}`}><strong>{value}</strong>{label}</li>)}</ul>
      <p className="event-muted">Credits: {batch.credits.consumed} used · {batch.credits.refunded} refunded{batch.credits.reserved ? ` · ${batch.credits.reserved} on hold` : ''}</p>
      <ul className="progress-list">{batch.sends.map(send => {
        const [label, tone] = send.status === 'skipped' ? [SKIP[send.skipReason] || 'Skipped', 'is-quiet'] : STATUS[send.status]
        return <li key={send.id}><span className="guest-initials" aria-hidden="true">{initials(send.guestName)}</span>
          <span className="progress-name">{send.guestName}{send.phoneLast4 && <small>··· {send.phoneLast4}</small>}{send.failureReason && <small className="progress-reason">{send.failureReason}</small>}</span>
          <span className={`chip ${tone}`}><span className="chip-dot" aria-hidden="true" />{label}</span></li>
      })}</ul></>}
  </div></Sheet>
}

function BuyCredits({ id, packs, onClose }) {
  const [busy, setBusy] = useState('')
  async function buy(pack) {
    setBusy(pack.id)
    try {
      const response = await api.post(`/events/${id}/whatsapp/packs`, { packId: pack.id })
      window.location.assign(response.data.authorizationUrl)
    } catch (err) {
      toast.error('Checkout did not start', { description: err.response?.data?.message || 'Nothing has been charged. Please try again.' })
      setBusy('')
    }
  }
  const best = packs.reduce((low, pack) => (pack.priceInNgn / pack.sends < low.priceInNgn / low.sends ? pack : low), packs[0])
  return <Sheet title="Buy WhatsApp credits" className="sheet-wide" onClose={() => { if (!busy) onClose() }}><div className="sheet-form one-send-sheet">
    <p className="event-muted">Credits are added to your VowLink account and work for any Pro event. Paid securely with Paystack; Paystack may add a small processing fee, shown before you pay.</p>
    <ul className="pack-list">{packs.map(pack => <li key={pack.id}>
      <button type="button" className={`pack${pack.id === best.id ? ' is-best' : ''}`} disabled={Boolean(busy)} onClick={() => buy(pack)}>
        {pack.id === best.id && <span className="pack-badge">Best value</span>}
        <strong>{pack.sends}</strong><span>credits</span>
        <em>{naira(pack.priceInNgn)}</em><small>{naira(Math.round((pack.priceInNgn / pack.sends) * 10) / 10)} per invitation</small>
        <span className="pack-cta">{busy === pack.id ? 'Opening checkout…' : 'Choose'}</span>
      </button></li>)}</ul>
  </div></Sheet>
}
