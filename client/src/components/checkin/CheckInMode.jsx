import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { toast } from '../../utils/toast'
import useQrScanner, { tokenFrom } from '../../utils/useQrScanner'
import { useConfirm } from '../ui/alert-dialog'
import Wordmark from '../Wordmark'
import { initials } from '../../pages/events/EventUi'
import '../../pages/events/eventSetup.css'
import '../../pages/events/eventStudio.css'
import './checkInMode.css'

// Organizer check-in mode, shared by original weddings and Your events. The organizer's
// own signed-in account acts as an usher: no PIN, no second sign-in. Each dashboard passes
// an adapter that talks to its existing check-in endpoints:
//   load({ query, status }) -> { title, search, staffMode, totals, guests? }
//   scan(token) -> { message, duplicate, guest }      check(guest) / undo(guest) -> { message, guest }
//   tokenPath: the pass link segment ('check-in' or 'event-check-in'); exitTo, exitLabel.
// Plans: QR scanning, arrival totals, guest search, manual check-in and undo on Plus and Pro
// (search); seating and usher access only when staffMode (Pro) is true.
const REFRESH_MS = 15000
const timeOf = value => value ? new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''
const byLabel = via => via === 'organizer' ? 'by you' : via === 'usher' ? 'by an usher' : ''
const party = guest => guest.response === 'Yes' && guest.confirmedGuests > 0 ? `${guest.confirmedGuests} confirmed of ${guest.allowedGuests} invited` : guest.response === 'No' ? 'Declined' : `${guest.allowedGuests} invited, no RSVP yet`

function ScanResult({ result, showSeat }) {
  if (!result) return null
  const { guest, tone, message } = result
  return <section className={`event-panel checkin-result is-${tone}`} aria-live="assertive">
    <span className="checkin-result-icon" aria-hidden="true"><Icon icon={tone === 'success' ? 'lucide:badge-check' : tone === 'warning' ? 'lucide:octagon-alert' : 'lucide:circle-x'} /></span>
    <div>
      <p className="checkin-result-message">{message}</p>
      {guest && <>
        <h2>{guest.guestName}</h2>
        <p className="event-muted">{party(guest)}{guest.category ? ` · ${guest.category}` : ''}</p>
        {showSeat && guest.tableName && <p className="checkin-seat"><Icon icon="lucide:armchair" aria-hidden="true" />{guest.tableName}{guest.seatNumber ? `, seat ${guest.seatNumber}` : ''}</p>}
      </>}
    </div>
  </section>
}

export default function CheckInMode({ adapter }) {
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('not_checked_in')
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState('')
  const [confirm, confirmElement] = useConfirm()
  const sequence = useRef(0)
  const scanBusy = useRef(false)

  const load = useCallback(async (text = query, filter = status) => {
    const current = ++sequence.current
    try {
      const next = await adapter.load({ query: text, status: filter })
      if (current === sequence.current) { setData(next); setLoadError('') }
    } catch (error) { if (current === sequence.current) setLoadError(error.response?.data?.message || 'Check-in mode could not load.') }
  }, [adapter, query, status])
  useEffect(() => { load() }, [status]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') load() }, REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load])

  const onCode = useCallback(async raw => {
    if (scanBusy.current) return
    const token = tokenFrom(raw, adapter.tokenPath)
    if (!token) { setResult({ tone: 'error', message: 'This is not a VowLink entry pass.' }); return }
    scanBusy.current = true
    try {
      const response = await adapter.scan(token)
      setResult({ tone: response.duplicate ? 'warning' : 'success', guest: response.guest,
        message: response.duplicate ? `Already checked in at ${timeOf(response.guest?.checkedInAt)}${response.guest?.checkedInVia ? ` ${byLabel(response.guest.checkedInVia)}` : ''}. Do not admit twice.` : 'Checked in. Welcome them in!' })
      navigator.vibrate?.(response.duplicate ? [80, 60, 80] : 60)
      load()
    } catch (error) {
      setResult({ tone: 'error', message: error.response?.status === 404 ? 'This QR code is not valid or has expired.' : error.response?.data?.message || 'Check-in failed. Please retry.' })
      navigator.vibrate?.([200])
    } finally { scanBusy.current = false }
  }, [adapter, load])
  const videoRef = useRef(null)
  const scanner = useQrScanner(onCode, { videoRef })

  async function check(guest) {
    setBusy(guest.id)
    try {
      const response = await adapter.check(guest)
      setResult({ tone: response.duplicate ? 'warning' : 'success', guest: response.guest || guest, message: response.duplicate ? 'Already checked in. Do not admit twice.' : 'Checked in. Welcome them in!' })
      await load()
    } catch (error) { toast.error(error.response?.data?.message || 'Check-in failed. Please retry.') }
    finally { setBusy('') }
  }
  async function undo(guest) {
    if (!await confirm({ title: `Undo ${guest.guestName}'s check-in?`, description: 'They return to the not-checked-in list. Their RSVP stays the same, and the undo is kept in the check-in history.', confirmLabel: 'Undo check-in', tone: 'danger', icon: 'lucide:rotate-ccw' })) return
    setBusy(guest.id)
    try { const response = await adapter.undo(guest); toast.success(response.message || 'Check-in undone.'); setResult(null); await load() }
    catch (error) { toast.error(error.response?.data?.message || 'Could not undo the check-in.') }
    finally { setBusy('') }
  }

  const totals = data?.totals || {}
  const percent = totals.eligible ? Math.min(100, Math.round((totals.checkedIn / totals.eligible) * 100)) : 0
  return <main className="event-onboarding event-public event-checkin checkin-mode">
    {confirmElement}
    <header className="checkin-mode-bar">
      <span className="checkin-mode-brand"><img src="/vowlink-mark.webp" alt="" /><Wordmark /></span>
      <Link to={adapter.exitTo} className="event-secondary checkin-exit" onClick={() => scanner.stop()}><Icon icon="lucide:log-out" aria-hidden="true" />{adapter.exitLabel || 'Exit check-in'}</Link>
    </header>
    <section className="checkin-mode-head">
      <p className="event-eyebrow">Check-in mode · signed in as the organizer</p>
      <h1>{data?.title || 'Guest check-in'}</h1>
    </section>
    {loadError && !data && <section className="event-panel"><p>{loadError}</p><button type="button" className="event-primary" onClick={() => load()}>Try again</button></section>}
    {data && <section className="event-panel checkin-stats" aria-label="Attendance">
      <div><strong>{totals.checkedIn ?? 0}</strong><span>of {totals.eligible ?? 0} invitations in</span></div>
      <div><strong>{totals.arrivedPeople ?? 0}</strong><span>of {totals.expectedPeople ?? 0} people arrived</span></div>
      <div className="checkin-stats-split"><span>{totals.byOrganizer ?? 0} by you</span><span>{totals.byUsher ?? 0} by ushers</span></div>
      <div className="event-plan-bar" aria-hidden="true"><span style={{ width: `${percent}%` }} /></div>
    </section>}

    <section className="event-panel checkin-scanner" aria-label="Scan entry passes">
      <div className={`checkin-video${scanner.scanning ? ' is-live' : ''}`}>
        <video ref={videoRef} muted playsInline aria-label="Camera preview" />
        {!scanner.scanning && <Icon icon="lucide:scan-qr-code" className="checkin-video-icon" aria-hidden="true" />}
      </div>
      {scanner.message && <p className="event-muted" role="status">{scanner.message}</p>}
      {scanner.scanning ? <button type="button" className="event-secondary" onClick={scanner.stop}><Icon icon="lucide:camera-off" aria-hidden="true" />Stop camera</button>
        : <button type="button" className="event-primary" onClick={scanner.start}><Icon icon="lucide:camera" aria-hidden="true" />{scanner.state === 'denied' ? 'Try the camera again' : 'Scan entry passes'}</button>}
    </section>

    <ScanResult result={result} showSeat={data?.staffMode} />

    {data?.search ? <section className="checkin-search" aria-label="Find a guest">
      <form className="filter-row" role="search" onSubmit={event => { event.preventDefault(); load() }}>
        <input type="search" className="search-field" aria-label="Find a guest" value={query} onChange={event => setQuery(event.target.value)} placeholder="Find a guest by name, phone or category" />
        <div className="segmented" role="group" aria-label="Show">{[['not_checked_in', 'Not in yet'], ['checked_in', 'Checked in'], ['all', 'Everyone']].map(([key, label]) => <button key={key} type="button" aria-pressed={status === key} onClick={() => setStatus(key)}>{label}</button>)}</div>
      </form>
      {data.guests?.length === 0 && <p className="event-muted">No guests match.</p>}
      {data.guests?.length > 0 && <ul className="event-guest-list">{data.guests.map(guest => <li className="event-panel guest-row" key={guest.id}>
        <span className="avatar" aria-hidden="true">{initials(guest.guestName || '?')}</span>
        <div className="guest-copy"><h3>{guest.guestName}</h3><p className="event-muted">{party(guest)}{data.staffMode && guest.tableName ? ` · ${guest.tableName}${guest.seatNumber ? `, seat ${guest.seatNumber}` : ''}` : ''}</p>
          {guest.checkedIn && <p className="event-muted">In at {timeOf(guest.checkedInAt)} {byLabel(guest.checkedInVia)}</p>}</div>
        <div className="event-guest-actions">{guest.checkedIn ? <button type="button" disabled={Boolean(busy)} onClick={() => undo(guest)}>Undo</button>
          : guest.response === 'Yes' && guest.confirmedGuests > 0 ? <button type="button" className="event-primary" disabled={Boolean(busy)} onClick={() => check(guest)}>{busy === guest.id ? 'Checking in…' : 'Check in'}</button>
          : <span className="chip is-quiet">{guest.response === 'No' ? 'Declined' : 'No RSVP'}</span>}</div>
      </li>)}</ul>}
      {!data.staffMode && <p className="event-muted checkin-plan-note">Seating and usher guest search are included in Pro.</p>}
    </section> : data && <p className="event-muted checkin-plan-note">Guest check-in is included in Plus and Pro.</p>}
  </main>
}
