import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { useEventScope } from './eventScope'
import { FeatureLocked } from './EventContentEditors'
import { entryUrl, useQrImage } from './eventQr'
import { initials, Sheet } from './EventUi'
import useErrorToast from '../../utils/useErrorToast'
import { confirmDialog } from '../../components/ui/alert-dialog'
import '../../components/checkin/checkInMode.css'

const REFRESH_MS = 15000
function EntryQr({ guest, onClose }) {
  const image = useQrImage(entryUrl(guest.checkInToken))
  return <Sheet title={`Entry QR · ${guest.guestName}`} onClose={onClose}><div className="event-qr-panel">
    {image ? <img src={image} alt={`Entry QR code for ${guest.guestName}`} width="220" height="220" /> : <p role="status">Preparing QR…</p>}
    <p className="event-muted">Guests also see this QR on their invitation after confirming attendance. Ushers scan it, then enter the event PIN.</p>
    {image && <a className="event-secondary" href={image} download={`${guest.guestName.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'guest'}-entry-qr.png`}>Download QR</a>}
  </div></Sheet>
}

export default function EventCheckInPanel({ id, features, onCountsChange }) {
  const isCurrent = useEventScope()
  const [data, setData] = useState(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [error, setError] = useState('')
  useErrorToast(error, { title: 'Check-in problem' })
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [pin, setPin] = useState('')
  const [qrGuest, setQrGuest] = useState(null)
  const sequence = useRef(0)
  const available = features?.checkIn?.available
  const load = useCallback(async () => {
    const current = ++sequence.current
    try {
      const response = await api.get(`/events/${id}/check-in`, { params: { q: query || undefined, status } })
      if (isCurrent() && current === sequence.current) { setData(response.data); setError('') }
    } catch (err) { if (isCurrent() && current === sequence.current) setError(err.response?.data?.message || 'Could not load check-in.') }
  }, [id, query, status, isCurrent])
  useEffect(() => { if (available) load() }, [available, load])
  // Live updates while the organizer keeps this view open on event day.
  useEffect(() => {
    if (!available) return undefined
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') { load(); onCountsChange?.() } }, REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [available, load, onCountsChange])
  if (!available) return <FeatureLocked title="QR check-in" plans="Plus and Pro" reason={features?.checkIn?.reason}>Give every confirmed guest an entry pass and let ushers scan them in.</FeatureLocked>
  async function change(guest, action) {
    setBusy(guest.id); setError(''); setNotice('')
    try {
      const response = await api.post(`/events/${id}/check-in/${guest.id}${action === 'undo' ? '/undo' : ''}`)
      if (isCurrent()) { setNotice(`${guest.guestName}: ${response.data.message}`); await load(); onCountsChange?.() }
    } catch (err) { if (isCurrent()) setError(err.response?.data?.message || 'Check-in failed. Please retry.') }
    finally { if (isCurrent()) setBusy('') }
  }
  async function savePin(value) {
    // Changing or turning off the PIN signs every usher out, so ask first.
    if (data?.pinEnabled && !await confirmDialog(value
      ? { title: 'Change the usher PIN?', description: 'Ushers who are signed in now will be signed out and need the new PIN to keep checking guests in.', confirmLabel: 'Change PIN', icon: 'lucide:key-round' }
      : { title: 'Turn off usher PIN access?', description: 'Ushers who are signed in now will be signed out, and nobody can use the usher page until you set a new PIN.', confirmLabel: 'Turn off PIN', tone: 'danger', icon: 'lucide:lock-open' })) return
    setBusy('pin'); setError(''); setNotice('')
    try {
      const response = await api.put(`/events/${id}/check-in/pin`, { pin: value })
      if (isCurrent()) { setData(current => ({ ...current, ...response.data })); setPin(''); setNotice(value ? 'Usher PIN saved. Previous usher sessions have been signed out.' : 'Usher PIN access turned off.') }
    } catch (err) { if (isCurrent()) setError(err.response?.data?.message || 'Could not save the PIN.') }
    finally { if (isCurrent()) setBusy('') }
  }
  const guests = data?.guests || []
  const eligible = guests.filter(guest => guest.response === 'Yes' && guest.confirmedGuests > 0)
  const checkedIn = data?.totals?.checkedIn ?? guests.filter(guest => guest.checkedIn).length
  const expected = data?.totals?.eligible ?? eligible.length
  const staffLink = `${window.location.origin}/event-check-in/staff?event=${encodeURIComponent(id)}`
  return <>
    {notice && <p role="status" className="event-notice">{notice}</p>}
    <section className="event-panel checkin-launch-panel">
      <div><h2>Check guests in yourself</h2><p className="event-muted">Open check-in mode on your phone to scan entry passes with your own account. No PIN needed.{data?.staffMode ? ' Guest search and seating are included.' : ''}</p></div>
      <Link to={`/events/${id}/check-in-mode`} className="event-primary checkin-launch"><Icon icon="lucide:scan-qr-code" aria-hidden="true" />Open check-in mode</Link>
    </section>
    {data && <div className="door-grid">
      <section className="event-panel door-progress" aria-labelledby="door-heading"><p className="event-eyebrow">Live on this page</p>
        <h2 id="door-heading"><strong>{checkedIn}</strong> of {expected} confirmed invitations checked in</h2>
        <div className="event-plan-bar" aria-hidden="true"><span style={{ width: `${expected ? Math.min(100, Math.round((checkedIn / expected) * 100)) : 0}%` }} /></div>
        <p className="event-muted">Updates every 15 seconds while this page is open. Only guests who RSVP’d Yes can be checked in.</p></section>
      <details className="event-panel extras usher-access" open={!data.pinEnabled}>
        <summary>Usher access <span className={`chip ${data.pinEnabled ? 'is-success' : 'is-quiet'}`}>{data.pinEnabled ? 'PIN active' : 'No PIN set'}</span></summary>
        <form className="event-form extras-fields" onSubmit={submit => { submit.preventDefault(); if (submit.currentTarget.reportValidity()) savePin(pin) }}>
          <p className="event-muted">Ushers scan a guest’s entry QR and enter this PIN once per device. Changing the PIN signs every usher out.</p>
          <label>{data.pinEnabled ? 'New PIN' : 'Event PIN'}<input inputMode="numeric" autoComplete="off" pattern="\d{4,8}" title="4 to 8 digits" placeholder="4 to 8 digits" required value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} /></label>
          <div className="sheet-actions"><button type="submit" className="event-primary" disabled={busy === 'pin'}>{data.pinEnabled ? 'Change PIN' : 'Set PIN'}</button>{data.pinEnabled && <button type="button" disabled={busy === 'pin'} onClick={() => savePin(null)}>Turn off PIN</button>}</div>
          {data.pinEnabled && (data.staffMode ? <p className="event-muted">Usher search link: <a href={staffLink} target="_blank" rel="noreferrer">open staff check-in</a>. It still requires the PIN.</p>
            : <p className="event-muted">Ushers scan each guest’s entry QR. Usher search mode (find guests by name) is included in Pro.</p>)}
        </form>
      </details>
    </div>}
    {qrGuest && <EntryQr guest={qrGuest} onClose={() => setQrGuest(null)} />}
    <form className="filter-row" role="search" onSubmit={submit => { submit.preventDefault(); load() }}>
      <input type="search" className="search-field" aria-label="Search guests" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search by name" />
      <div className="segmented" role="group" aria-label="Show">{[['all', 'Everyone'], ['not_checked_in', 'Not in yet'], ['checked_in', 'Checked in']].map(([key, label]) => <button key={key} type="button" aria-pressed={status === key} onClick={() => setStatus(key)}>{label}</button>)}</div>
    </form>
    {!data && !error && <p role="status">Loading check-in…</p>}
    {data && guests.length === 0 && <p className="event-muted">No guests match this view.</p>}
    {guests.length > 0 && <ul className="event-guest-list">{guests.map(guest => <li className="event-panel guest-row" key={guest.id}>
      <span className="avatar" aria-hidden="true">{initials(guest.guestName)}</span>
      <div className="guest-copy"><h3>{guest.guestName}</h3><p className="event-muted">{guest.response === 'Yes' ? `Confirmed: ${guest.confirmedGuests} of ${guest.allowedGuests}` : guest.response === 'No' ? 'Declined' : 'Awaiting RSVP'}</p></div>
      {(guest.checkedIn || guest.checkInToken) && <span className={`chip ${guest.checkedIn ? 'is-success' : 'is-quiet'}`}><span className="chip-dot" aria-hidden="true" />{guest.checkedIn ? `In ${guest.checkedInAt ? new Date(guest.checkedInAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''}` : 'Not checked in'}</span>}
      <div className="event-guest-actions">{guest.checkInToken && <button type="button" onClick={() => setQrGuest(guest)}><Icon icon="lucide:qr-code" aria-hidden="true" />Entry QR</button>}
        {guest.checkedIn ? <button type="button" disabled={Boolean(busy)} onClick={() => change(guest, 'undo')}>Undo check-in</button>
          : guest.checkInToken ? <button type="button" className="event-primary" disabled={Boolean(busy)} onClick={() => change(guest, 'checkin')}>Check in</button> : null}</div></li>)}</ul>}
  </>
}
