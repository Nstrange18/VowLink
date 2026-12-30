import Wordmark from '../../components/Wordmark'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import './eventSetup.css'
import './eventStudio.css'
import { initials, LoadFailed } from './EventUi'
import useErrorToast from '../../utils/useErrorToast'
import useQrScanner, { tokenFrom } from '../../utils/useQrScanner'
import '../../components/checkin/checkInMode.css'

// Event-day entry for new Wedding/Birthday events. Legacy /check-in pages are untouched.
const ACCESS_KEY = 'vowlink_event_checkin_access'
const storedAccess = () => sessionStorage.getItem(ACCESS_KEY) || ''
const timeOf = value => value ? new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''
function Frame({ title, children }) {
  return <main className="event-onboarding event-public event-checkin"><header className="event-public-brand"><img src="/vowlink-mark.webp" alt="" /><Wordmark /></header>
    <section className="event-panel event-checkin-card"><p className="event-eyebrow">Guest entry</p><h1>{title}</h1>{children}</section></main>
}
function PinForm({ busy, onSubmit, label = 'Event check-in PIN' }) {
  const [pin, setPin] = useState('')
  return <form className="event-form" onSubmit={event => { event.preventDefault(); if (event.currentTarget.reportValidity()) onSubmit(pin) }}>
    <label>{label}<input inputMode="numeric" autoComplete="off" pattern="\d{4,8}" title="4 to 8 digits" required value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} /></label>
    <button type="submit" className="event-primary" disabled={busy}>{busy ? 'Checking…' : 'Unlock check-in'}</button>
  </form>
}

export function EventCheckInScanPage() {
  const { token } = useParams()
  const [record, setRecord] = useState(null)
  const [error, setError] = useState('')
  useErrorToast(error, { title: 'Check-in problem' })
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [needsPin, setNeedsPin] = useState(() => !storedAccess() && !localStorage.getItem('token'))
  useEffect(() => {
    let active = true
    api.get(`/public-events/check-in/${token}`, { skipAuth: true }).then(response => { if (active) setRecord(response.data) })
      .catch(err => { if (active) setError(err.response?.data?.message || 'This check-in QR code could not be loaded.') })
    return () => { active = false }
  }, [token])
  async function checkIn(accessToken = storedAccess()) {
    setBusy(true); setError(''); setNotice('')
    try {
      // Owner sessions authorize via Authorization; ushers via their PIN token.
      const response = await api.post(`/public-events/check-in/${token}`, { accessToken: accessToken || undefined })
      setRecord(current => ({ ...current, guest: response.data.guest })); setNeedsPin(false)
      setNotice(response.data.duplicate ? `Already checked in at ${timeOf(response.data.guest.checkedInAt)}. Do not admit twice.` : 'Checked in. Welcome them in!')
    } catch (err) {
      if (err.response?.status === 403 && /PIN/.test(err.response?.data?.message || '')) { sessionStorage.removeItem(ACCESS_KEY); setNeedsPin(true) }
      setError(err.response?.data?.message || 'Check-in failed. Please retry.')
    } finally { setBusy(false) }
  }
  async function unlock(pin) {
    setBusy(true); setError('')
    try { const response = await api.post(`/public-events/check-in/${token}/access`, { pin }, { skipAuth: true }); sessionStorage.setItem(ACCESS_KEY, response.data.accessToken); setBusy(false); await checkIn(response.data.accessToken) }
    catch (err) { setError(err.response?.data?.message || 'Invalid check-in PIN.'); setBusy(false) }
  }
  if (!record) return <Frame title="Check-in">{error ? <LoadFailed title="Guest pass did not load" retry={() => window.location.reload()} /> : <p role="status">Loading guest…</p>}</Frame>
  const { guest, event } = record
  const eligible = guest.response === 'Yes' && guest.confirmedGuests > 0
  return <Frame title={guest.guestName}>
    <p className="event-muted">{event.title}</p>
    <dl className="event-checkin-facts"><div><dt>Party</dt><dd>{eligible ? `${guest.confirmedGuests} confirmed of ${guest.allowedGuests}` : `${guest.allowedGuests} invited`}</dd></div><div><dt>RSVP</dt><dd>{guest.response === 'Yes' ? 'Attending' : guest.response === 'No' ? 'Declined' : 'No reply yet'}</dd></div><div><dt>Status</dt><dd className={guest.checkedIn ? 'is-done' : ''}>{guest.checkedIn ? `Checked in ${timeOf(guest.checkedInAt)}` : 'Not checked in'}</dd></div></dl>
    {notice && <p role="status" className="event-notice">{notice}</p>}
    {guest.checkedIn && !notice && <p role="status" className="event-notice">Already checked in at {timeOf(guest.checkedInAt)}. Do not admit this invitation twice.</p>}
    {!eligible && <p className="event-notice">This guest has not confirmed attendance, so they cannot be checked in.</p>}
    {eligible && !guest.checkedIn && (needsPin ? (record.pinEnabled ? <PinForm busy={busy} onSubmit={unlock} /> : <p className="event-notice">The organizer has not set an usher PIN. Ask them to set one, or sign in as the organizer.</p>)
      : <button type="button" className="event-primary" disabled={busy} onClick={() => checkIn()}><Icon icon="lucide:badge-check" aria-hidden="true" />{busy ? 'Checking in…' : 'Check in guest'}</button>)}
    {storedAccess() && <p className="event-muted"><Link to="/event-check-in/staff">Open the usher page</Link></p>}
  </Frame>
}

// In-page camera for ushers: scans a guest's entry QR and checks it in with the usher's PIN
// access, without leaving the list. The same scanner as the organizer's check-in mode.
function UsherScanner({ access, eventId, onResult }) {
  const videoRef = useRef(null)
  const [busy, setBusy] = useState(false)
  async function onCode(raw) {
    const token = tokenFrom(raw, 'event-check-in')
    if (!token) { onResult({ error: 'That QR code is not a VowLink entry pass.' }); return }
    if (busy) return
    setBusy(true)
    try {
      const response = await api.post(`/public-events/check-in/${token}`, { accessToken: access, event: eventId || undefined }, { skipAuth: true })
      onResult({ message: `${response.data.guest?.guestName || 'Guest'}: ${response.data.duplicate ? 'already checked in.' : 'checked in.'}` })
    } catch (err) { onResult({ error: err.response?.data?.message || 'Check-in failed. Please retry.' }) }
    finally { setBusy(false) }
  }
  const scanner = useQrScanner(onCode, { videoRef })
  useEffect(() => () => scanner.stop(), []) // eslint-disable-line react-hooks/exhaustive-deps
  return <section className="checkin-scanner usher-scanner" aria-label="Scan entry passes">
    <div className={`checkin-video${scanner.scanning ? ' is-live' : ''}`}>
      <video ref={videoRef} muted playsInline aria-label="Camera preview" />
      {!scanner.scanning && <Icon icon="lucide:scan-qr-code" className="checkin-video-icon" aria-hidden="true" />}
    </div>
    {scanner.message && <p className="event-muted" role="status">{scanner.message}</p>}
    {scanner.scanning ? <button type="button" className="event-secondary" onClick={scanner.stop}><Icon icon="lucide:camera-off" aria-hidden="true" />Stop camera</button>
      : <button type="button" className="event-primary" onClick={scanner.start}><Icon icon="lucide:camera" aria-hidden="true" />{scanner.state === 'denied' ? 'Try the camera again' : 'Scan entry passes'}</button>}
  </section>
}

export function EventCheckInStaffPage() {
  const [params] = useSearchParams()
  const [access, setAccess] = useState(storedAccess)
  // What the PIN unlocked: the event and whether usher guest search (Pro) is included.
  const [meta, setMeta] = useState(() => { try { return JSON.parse(sessionStorage.getItem(`${ACCESS_KEY}:meta`) || '{}') } catch { return {} } })
  const canSearch = meta.search !== false
  const [eventTitle, setEventTitle] = useState(meta.eventTitle || '')
  const [scannedEvent, setScannedEvent] = useState(meta.workspaceId || '')
  const [query, setQuery] = useState('')
  const [guests, setGuests] = useState(null)
  const [error, setError] = useState('')
  useErrorToast(error, { title: 'Check-in problem' })
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const eventId = params.get('event')
  const search = useCallback(async (token = access, text = query) => {
    if (!token || !canSearch) return
    try {
      const response = await api.post('/public-events/check-in-staff/search', { accessToken: token, query: text }, { skipAuth: true })
      setGuests(response.data.guests); setEventTitle(response.data.event.title); setScannedEvent(response.data.event.id || ''); setError('')
    } catch (err) {
      // Plus: the PIN works for scanning; guest search on the usher page is Pro.
      if (err.response?.data?.code === 'USHER_SEARCH_PRO') { const next = { ...meta, search: false }; sessionStorage.setItem(`${ACCESS_KEY}:meta`, JSON.stringify(next)); setMeta(next); return }
      if (err.response?.status === 403) { sessionStorage.removeItem(ACCESS_KEY); setAccess('') }
      setError(err.response?.data?.message || 'Could not search guests.')
    }
  }, [access, query, canSearch, meta])
  useEffect(() => { search() }, [access]) // eslint-disable-line react-hooks/exhaustive-deps
  async function unlock(pin) {
    setBusy(true); setError('')
    try { const response = await api.post('/public-events/check-in-staff/access', { event: eventId, pin }, { skipAuth: true }); const next = { workspaceId: response.data.workspaceId, eventTitle: response.data.eventTitle, search: response.data.search !== false }; sessionStorage.setItem(`${ACCESS_KEY}:meta`, JSON.stringify(next)); setMeta(next); setEventTitle(next.eventTitle || ''); setScannedEvent(next.workspaceId || ''); sessionStorage.setItem(ACCESS_KEY, response.data.accessToken); setAccess(response.data.accessToken) }
    catch (err) { setError(err.response?.data?.message || 'Invalid check-in PIN.') }
    finally { setBusy(false) }
  }
  async function change(guest, undo) {
    setBusy(true); setError(''); setNotice('')
    try { const response = await api.post(`/public-events/check-in-staff/${guest.id}${undo ? '/undo' : ''}`, { accessToken: access }, { skipAuth: true }); setNotice(`${guest.guestName}: ${response.data.message}`); await search() }
    catch (err) { setError(err.response?.data?.message || 'Check-in failed. Please retry.') }
    finally { setBusy(false) }
  }
  if (!access) return <Frame title="Usher check-in">
    {eventId ? <PinForm busy={busy} onSubmit={unlock} /> : <p className="event-notice">Open the usher link shared by the organizer, or scan a guest’s entry QR to start.</p>}</Frame>
  return <Frame title={eventTitle || 'Usher check-in'}>
    {notice && <p role="status" className="event-notice">{notice}</p>}
    <UsherScanner access={access} eventId={scannedEvent} onResult={({ message, error: problem }) => { if (problem) { setNotice(''); setError(problem) } else { setError(''); setNotice(message); search() } }} />
    {canSearch ? <><form className="usher-search" role="search" onSubmit={event => { event.preventDefault(); search() }}><input type="search" className="search-field" aria-label="Find a guest" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a guest by name" /><button type="submit" className="event-secondary"><Icon icon="lucide:search" aria-hidden="true" />Search</button></form>
    {!guests && <p role="status">Loading guests…</p>}
    {guests?.length === 0 && <p className="event-muted">No guests match.</p>}
    {guests?.length > 0 && <ul className="event-guest-list">{guests.map(guest => <li className="event-panel guest-row" key={guest.id}><span className="avatar" aria-hidden="true">{initials(guest.guestName)}</span><div className="guest-copy"><h3>{guest.guestName}</h3><p className="event-muted">{guest.response === 'Yes' ? `${guest.confirmedGuests} confirmed` : guest.response === 'No' ? 'Declined' : 'No reply yet'} · {guest.checkedIn ? `In at ${timeOf(guest.checkedInAt)}` : 'Not checked in'}</p></div>
      <div className="event-guest-actions">{guest.checkedIn ? <button type="button" disabled={busy} onClick={() => change(guest, true)}>Undo</button> : guest.response === 'Yes' && guest.confirmedGuests > 0 ? <button type="button" className="event-primary" disabled={busy} onClick={() => change(guest, false)}>Check in</button> : null}</div></li>)}</ul>}</>
      : <p className="event-muted usher-plan-note">Scan each guest’s entry pass to check them in. Finding guests by name on this page is included in Pro.</p>}
    <button type="button" className="event-secondary usher-end" onClick={() => { sessionStorage.removeItem(ACCESS_KEY); sessionStorage.removeItem(`${ACCESS_KEY}:meta`); setAccess(''); setMeta({}); setGuests(null) }}><Icon icon="lucide:log-out" aria-hidden="true" />End usher session</button>
  </Frame>
}
