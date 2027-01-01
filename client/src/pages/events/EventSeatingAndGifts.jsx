import { useCallback, useEffect, useState } from 'react'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { useEventScope } from './eventScope'
import UnsavedSetupDialog from './UnsavedSetupDialog'
import useEventLeaveGuard from './useEventLeaveGuard'
import { FeatureLocked } from './EventContentEditors'
import { LoadFailed, SaveBar } from './EventUi'
import UiGlyph from './UiGlyph'
import { useConfirm } from '../../components/ui/alert-dialog'
import useErrorToast from '../../utils/useErrorToast'
import OnlineGiftsPanel from '../../components/gifts/OnlineGiftsPanel'

const seatLabel = count => `${count} seat${count === 1 ? '' : 's'}`
const guestSeats = guest => guest.response === 'No' ? 'Declined' : guest.response === 'Yes' ? `${seatLabel(guest.seats)} confirmed` : `${seatLabel(guest.seats)} held (awaiting reply)`

export function SeatingManager({ id, features }) {
  const isCurrent = useEventScope()
  const [confirm, confirmElement] = useConfirm()
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useErrorToast(error, { title: 'Seating not updated' })
  const [draft, setDraft] = useState({ name: '', shape: 'circle', capacity: 8 })
  const available = features?.seating?.available
  const load = useCallback(async () => {
    try { const response = await api.get(`/events/${id}/seating`); if (isCurrent()) { setData(response.data); setError('') } }
    catch (err) { if (isCurrent()) setError(err.response?.data?.message || 'Could not load seating.') }
  }, [id, isCurrent])
  useEffect(() => { if (available) load() }, [available, load])
  if (!available) return <FeatureLocked title="Seating chart" plans="Pro" reason={features?.seating?.reason}>Plan tables and seats for every confirmed party.</FeatureLocked>
  async function run(work, success) {
    setBusy(true); setError(''); setNotice('')
    try { const response = await work(); if (isCurrent()) { setData(response.data); if (success) setNotice(success) } return true }
    catch (err) { if (isCurrent()) { setError(err.response?.data?.message || 'Seating change failed.'); load() } return false }
    finally { if (isCurrent()) setBusy(false) }
  }
  const tableOptions = data?.tables || []
  return <>
    {confirmElement}
    {notice && <p role="status" className="event-notice">{notice}</p>}
    <form className="event-panel event-form" onSubmit={event => { event.preventDefault(); if (event.currentTarget.reportValidity()) run(() => api.post(`/events/${id}/seating/tables`, { ...draft, name: draft.name.trim() }), `${draft.name.trim()} added.`).then(ok => { if (ok) setDraft(current => ({ ...current, name: '' })) }) }}>
      <div className="event-form-heading"><h2>Add a table</h2><p>Seats count each invitation’s confirmed party, or its full allowance while the reply is pending. Declined guests need no seat.</p></div>
      <fieldset className="event-form-fields table-fields" disabled={busy}>
        <label>Table name<input required maxLength={80} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="Table 1" /></label>
        <label>Seats<input type="number" min="2" max="20" required value={draft.capacity} onChange={e => setDraft({ ...draft, capacity: Number(e.target.value) })} /></label>
        <label>Shape<select value={draft.shape} onChange={e => setDraft({ ...draft, shape: e.target.value })}><option value="circle">Round</option><option value="rectangle">Long</option></select></label>
        <button type="submit" className="event-primary"><Icon icon="lucide:plus" aria-hidden="true" />Add table</button></fieldset>
    </form>
    {!data && !error && <p role="status">Loading seating…</p>}
    {data && <div className="seating-board">
      <section className="event-panel unseated"><h2>Not yet seated <span className="event-muted">({data.unassigned.length})</span></h2>
        {data.unassigned.length === 0 ? <p className="event-muted">Everyone with an invitation has a table.</p> :
          <ul className="event-seat-list">{data.unassigned.map(guest => <li key={guest.id}><div><strong>{guest.guestName}</strong><span className="event-muted">{guestSeats(guest)}</span></div>
            {guest.response !== 'No' && tableOptions.length > 0 && <label className="event-seat-move"><span className="event-sr-only">Seat {guest.guestName} at</span><select aria-label={`Seat ${guest.guestName} at`} disabled={busy} value="" onChange={e => run(() => api.put(`/events/${id}/seating/guests/${guest.id}`, { tableId: e.target.value }), `${guest.guestName} seated.`)}><option value="" disabled>Choose table</option>{tableOptions.map(table => <option key={table.id} value={table.id}>{table.name} ({table.capacity - table.seatsUsed} free)</option>)}</select></label>}</li>)}</ul>}
      </section>
      {data.tables.length === 0 && <p className="event-notice">No tables yet. Add your first table above, then choose a table for each guest.</p>}
      <ul className="event-table-grid">{data.tables.map(table => <li key={table.id} className="event-panel">
        <div className="event-section-heading"><div><h3>{table.name}</h3><p className="event-muted">{table.shape === 'circle' ? 'Round' : 'Long'} · {table.seatsUsed} / {table.capacity} seats</p></div>
          <button type="button" disabled={busy} aria-label={`Delete ${table.name}`} onClick={async () => { if (await confirm({ title: `Delete ${table.name}?`, description: 'Its guests return to Not yet seated. Their invitations and replies are kept.', confirmLabel: 'Delete table', tone: 'danger' })) run(() => api.delete(`/events/${id}/seating/tables/${table.id}`), `${table.name} deleted.`) }}><UiGlyph name="trash" /></button></div>
        <meter min="0" max={table.capacity} value={table.seatsUsed} aria-label={`${table.name} seats used`} />
        {table.guests.length === 0 ? <p className="event-muted">No one seated yet.</p> : <ul className="event-seat-list">{table.guests.map(guest => <li key={guest.id}><div><strong>{guest.guestName}</strong><span className="event-muted">{guestSeats(guest)}</span></div><button type="button" disabled={busy} onClick={() => run(() => api.put(`/events/${id}/seating/guests/${guest.id}`, { tableId: null }), `${guest.guestName} unseated.`)}>Unseat</button></li>)}</ul>}
      </li>)}</ul>
    </div>}
  </>
}

const EMPTY_GIFTS = { enabled: false, note: '', bankName: '', accountName: '', accountNumber: '' }
// The online gifts switch has its own route, so it is kept out of the editable details.
const editable = ({ online: _online, ...gifts }) => gifts
export function GiftsEditor({ id, type }) {
  const isCurrent = useEventScope()
  const [state, setState] = useState(null)
  const [values, setValues] = useState(EMPTY_GIFTS)
  const [saved, setSaved] = useState(EMPTY_GIFTS)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [online, setOnline] = useState(false)
  useErrorToast(state ? '' : error, { title: 'Could not load gift details', retry: () => window.location.reload() })
  useEffect(() => {
    let active = true
    api.get(`/events/${id}/content`).then(response => { if (active && isCurrent()) { setState(response.data); setOnline(Boolean(response.data.content.gifts.online)); setValues(editable(response.data.content.gifts)); setSaved(editable(response.data.content.gifts)) } })
      .catch(err => { if (active && isCurrent()) setError(err.response?.data?.message || 'Could not load gift details.') })
    return () => { active = false }
  }, [id, isCurrent])
  const dirty = JSON.stringify(values) !== JSON.stringify(saved)
  const save = useCallback(async () => {
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await api.put(`/events/${id}/gifts`, { revision: state.event.revision, ...values })
      if (!isCurrent()) return false
      setState(response.data); setValues(editable(response.data.content.gifts)); setSaved(editable(response.data.content.gifts)); setNotice('Gift details saved.'); return true
    } catch (err) { if (isCurrent()) setError(err.response?.data?.message || 'Save interrupted. Your edits are still here.'); return false }
    finally { if (isCurrent()) setBusy(false) }
  }, [id, state, values, isCurrent])
  const blocker = useEventLeaveGuard(dirty, busy, isCurrent)
  if (!state) return error ? <LoadFailed retry={() => window.location.reload()} /> : <div className="event-panel event-skeleton" role="status" aria-label="Loading section"><span /><span /><span /></div>
  const change = patch => { setNotice(''); setValues(current => ({ ...current, ...patch })) }
  return <>
    <form id="gifts-form" className="event-panel event-form" onSubmit={event => { event.preventDefault(); save() }}>
      <div className="event-form-heading"><h2>Gifts</h2><p>Share a note and, if you wish, bank transfer details for guests to copy. To let guests send gifts online instead, set up Online gifts below.</p></div>
      <fieldset className="event-form-fields" disabled={busy}>
        <label className="event-check"><input type="checkbox" checked={values.enabled} onChange={e => change({ enabled: e.target.checked })} />Show gift details on invitations</label>
        <label>Note to guests<textarea maxLength={1000} rows={3} value={values.note} onChange={e => change({ note: e.target.value })} placeholder={type === 'wedding' ? 'Your love and presence mean the most to us.' : 'Your presence is the best gift.'} /></label>
        <div className="event-field-grid"><label>Bank name<input maxLength={120} value={values.bankName} onChange={e => change({ bankName: e.target.value })} /></label><label>Account name<input maxLength={160} value={values.accountName} onChange={e => change({ accountName: e.target.value })} /></label></div>
        <label>Account number<input inputMode="numeric" maxLength={20} value={values.accountNumber} onChange={e => change({ accountNumber: e.target.value })} /></label>
        <p className="event-muted">{online ? 'Online gifts are on, so guests do not see these bank details. They show again if you turn online gifts off.' : 'Double-check these details. Anyone with an invitation link will see them while gifts are shown.'}</p>
      </fieldset>
    </form>
    <OnlineGiftsPanel scope={{ kind: 'event', id }} onOnlineChange={enabled => { setOnline(enabled); api.get(`/events/${id}/content`).then(response => { if (isCurrent()) { setState(response.data); setSaved(editable(response.data.content.gifts)); setValues(current => ({ ...current, enabled: response.data.content.gifts.enabled })) } }).catch(() => {}) }} />
    <SaveBar form="gifts-form" busy={busy} dirty={dirty} notice={notice} error={error} label="Save gift details" />
    <UnsavedSetupDialog blocker={blocker} busy={busy} dirty={dirty} error={error} save={save} isCurrent={isCurrent} completed />
  </>
}
