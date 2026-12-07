import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { useEventScope } from './eventScope'
import { initials, RowMenu, Sheet } from './EventUi'
import UnsavedSetupDialog from './UnsavedSetupDialog'
import useEventLeaveGuard from './useEventLeaveGuard'

const PAGE_SIZE = 25
const CATEGORIES = ['Guest', 'Family', 'Friend', 'Colleague', 'VIP']
const rsvpOf = guest => !guest.response ? 'awaiting' : guest.response.attending === 'Yes' ? 'accepted' : 'declined'
const rsvpLabel = guest => ({ awaiting: 'Awaiting reply', declined: 'Declined', accepted: `Attending: ${guest.response?.numberOfGuests}` })[rsvpOf(guest)]
const RSVP_CHIP = { awaiting: 'is-quiet', accepted: 'is-success', declined: 'is-danger' }
const shortDate = value => new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const shareText = (kind, guest, event, deadline, link) => kind === 'reminder'
  ? `Hello ${guest.guestName}, a gentle reminder to RSVP for ${event.shared.title}${deadline ? ` by ${new Date(deadline).toLocaleDateString(undefined, { dateStyle: 'long' })}` : ''}. Your personal invitation: ${link}`
  : `Hello ${guest.guestName}, you are invited to ${event.shared.title}. Open your personal invitation and RSVP here: ${link}`

export default function EventGuests({ id, published, event, deadline, counts, onChanged }) {
  const isCurrent = useEventScope()
  const [list, setList] = useState(null)
  const [page, setPage] = useState(1)
  // Search and reply filters look across every page, so the full list is
  // loaded once, only when first needed.
  const [everyone, setEveryone] = useState(null)
  const [query, setQuery] = useState('')
  const [reply, setReply] = useState('all')
  const [error, setError] = useState('')
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)
  const form = useRef(null)
  const pending = useRef(null)
  const retry = useRef(null)
  const loadSequence = useRef(0)
  const blocker = useEventLeaveGuard(dirty, busy || removing, isCurrent)
  const filtering = Boolean(query.trim()) || reply !== 'all'

  const fetchPage = useCallback(async number => (await api.get(`/events/${id}/guests?page=${number}`)).data, [id])
  const load = useCallback(async () => {
    const sequence = ++loadSequence.current
    try { const data = await fetchPage(page); if (isCurrent() && sequence === loadSequence.current) setList(data) }
    catch (err) { if (isCurrent() && sequence === loadSequence.current) setError(err.response?.data?.message || 'Could not load guests.') }
  }, [fetchPage, page, isCurrent])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (!filtering || everyone) return undefined
    let active = true
    fetchPage(1).then(async first => {
      const rest = await Promise.all(Array.from({ length: Math.max(0, first.pages - 1) }, (_, index) => fetchPage(index + 2)))
      const unique = new Map([first, ...rest].flatMap(data => data.guests).map(guest => [guest.id, guest]))
      if (active && isCurrent()) setEveryone([...unique.values()])
    }).catch(err => { if (active && isCurrent()) setError(err.response?.data?.message || 'Could not search the guest list. Please try again.') })
    return () => { active = false }
  }, [filtering, everyone, fetchPage, isCurrent])

  // After a change, refresh the visible page. While filtering, re-read only the
  // page holding that guest instead of the whole list.
  async function refresh(guestId, removed = false) {
    onChanged?.()
    await load()
    if (!everyone) return
    if (removed) { setEveryone(current => current?.filter(guest => guest.id !== guestId)); return }
    if (!filtering) { setEveryone(null); return }
    try {
      const index = everyone.findIndex(guest => guest.id === guestId)
      const fresh = (await fetchPage(Math.floor(Math.max(0, index) / PAGE_SIZE) + 1)).guests
      if (!isCurrent()) return
      setEveryone(current => {
        if (!current) return current
        const updates = new Map(fresh.map(guest => [guest.id, guest]))
        const known = new Set(current.map(guest => guest.id))
        return [...fresh.filter(guest => !known.has(guest.id)), ...current.map(guest => updates.get(guest.id) || guest)]
      })
    } catch { if (isCurrent()) setEveryone(null) }
  }
  function save(another = false) {
    if (pending.current) return pending.current
    if (!form.current?.reportValidity() || !isCurrent()) return Promise.resolve(false)
    const fields = Object.fromEntries(new FormData(form.current))
    const values = { guestName: fields.guestName, allowedGuests: Number(fields.allowedGuests), category: fields.category, phoneNumber: fields.phoneNumber.trim() }
    if (editing.id) values.revision = editing.revision
    const fingerprint = JSON.stringify(values)
    if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, key: crypto.randomUUID() }
    setBusy(true); setFormError(''); setNotice('')
    pending.current = (async () => {
      try {
        if (editing.id) await api.put(`/events/${id}/guests/${editing.id}`, values)
        else await api.post(`/events/${id}/guests`, values, { headers: { 'Idempotency-Key': retry.current.key } })
        if (!isCurrent()) return false
        // Ready for the next guest straight away; the list catches up behind the form.
        setDirty(false); setBusy(false); retry.current = null
        setEditing(another === true ? { added: values.guestName, category: values.category, key: crypto.randomUUID() } : null)
        setNotice('Guest saved.'); refresh(editing.id); return true
      } catch (err) {
        if (isCurrent()) setFormError(err.response?.status >= 500 ? 'This guest could not be saved because of a server problem. Your details are still here. Please try again.'
          : err.response?.data?.message || 'Save interrupted. Your edits are still here.')
        return false
      } finally { pending.current = null; if (isCurrent()) setBusy(false) }
    })()
    return pending.current
  }
  async function remove(guest) {
    if (removing || !window.confirm(`Remove ${guest.guestName}? Their invitation link will stop working and their response will be excluded from event counts.`)) return
    setRemoving(true); setError(''); setNotice('')
    try { await api.delete(`/events/${id}/guests/${guest.id}`, { data: { revision: guest.revision } }); if (isCurrent()) { setNotice('Guest removed. Invitation access revoked.'); await refresh(guest.id, true) } }
    catch (err) { if (isCurrent()) setError(err.response?.data?.message || 'Could not remove guest.') }
    finally { if (isCurrent()) setRemoving(false) }
  }
  function edit(guest = {}) { setEditing(guest); setDirty(false); setError(''); setFormError(''); setNotice('') }
  function closeForm() {
    if (busy || (dirty && !window.confirm('Discard guest edits?'))) return
    setEditing(null); setDirty(false); setFormError('')
  }
  // Opens the organizer's own WhatsApp with a prepared message. Nothing is sent
  // by VowLink; the server records the share and enforces reminder cooldowns.
  async function share(guest, kind) {
    const tab = window.open('', '_blank')
    setError(''); setNotice('')
    try {
      const response = await api.post(`/events/${id}/guests/${guest.id}/whatsapp-share`, { kind })
      const text = shareText(kind, guest, event, deadline, `${window.location.origin}/event-invite/${guest.token}`)
      const url = `https://wa.me/${response.data.phoneNumber || ''}?text=${encodeURIComponent(text)}`
      if (tab) { tab.opener = null; tab.location.href = url } else window.open(url, '_blank', 'noopener')
      if (isCurrent()) { setNotice(`WhatsApp opened for ${guest.guestName}. Press send in WhatsApp to deliver it.`); await refresh(guest.id) }
    } catch (err) { tab?.close(); if (isCurrent()) setError(err.response?.data?.message || 'Could not prepare the WhatsApp message.') }
  }
  async function copy(guest) {
    setError('')
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/event-invite/${guest.token}`)
      if (isCurrent()) setNotice(`Invitation link copied for ${guest.guestName}.`)
    } catch { if (isCurrent()) setError('Could not copy the link. Open the invitation and copy its address instead.') }
  }

  const text = query.trim().toLowerCase()
  const shown = filtering ? everyone?.filter(guest => (reply === 'all' || rsvpOf(guest) === reply) && (!text || guest.guestName.toLowerCase().includes(text))) : list?.guests
  return <>
    <div className="list-toolbar">
      <div className="event-section-heading"><h2>Guest list {list && <span>({list.total})</span>}</h2><button type="button" className="event-primary" onClick={() => edit()}><Icon icon="lucide:user-plus" aria-hidden="true" />Add guest</button></div>
      {list?.total > 0 && <div className="filter-row" role="search" aria-label="Guest list">
        <input type="search" className="search-field" aria-label="Search guests by name" placeholder="Search by name" value={query} onChange={e => setQuery(e.target.value)} />
        <div className="segmented" role="group" aria-label="Filter by reply">{[['all', 'All', list.total], ['awaiting', 'Awaiting', counts?.awaiting], ['accepted', 'Attending', counts?.accepted], ['declined', 'Declined', counts?.declined]].map(([key, label, count]) =>
          <button key={key} type="button" aria-pressed={reply === key} onClick={() => setReply(key)}>{label}{count !== undefined && <small>{count}</small>}</button>)}</div>
      </div>}
    </div>
    {error && <p role="alert" className="event-error">{error}</p>}{notice && !editing && <p role="status" className="event-notice">{notice}</p>}
    {!published && <p className="event-notice">Guest links are currently unavailable. <Link to={`/events/${id}/invitation`}>Review invitation publishing</Link> before sharing.</p>}
    {!shown && !error && <p role="status" className="event-muted">{filtering ? 'Searching the guest list…' : 'Loading guests…'}</p>}
    {list?.total === 0 && <section className="event-panel empty-state"><Icon icon="lucide:users" aria-hidden="true" /><h2>Your guest list starts here</h2><p className="event-muted">Add one invitation per household or guest, with an allowance of up to ten people. Links stay private until you publish this event’s invitation.</p></section>}
    {filtering && shown?.length === 0 && <p role="status" className="event-notice">No guests match. <button type="button" className="text-button" onClick={() => { setQuery(''); setReply('all') }}>Clear search</button></p>}
    {shown?.length > 0 && <ul className="event-guest-list">{shown.map(guest => {
      const kind = guest.whatsapp?.invitationAt && !guest.response ? 'reminder' : 'invitation'
      const invite = <button type="button" key="invite" onClick={() => share(guest, 'invitation')}><Icon icon="lucide:message-circle" aria-hidden="true" />WhatsApp invite</button>
      const reminder = <button type="button" key="reminder" onClick={() => share(guest, 'reminder')}><Icon icon="lucide:bell-ring" aria-hidden="true" />WhatsApp reminder</button>
      return <li className="event-panel guest-row" key={guest.id}>
        <span className="avatar" aria-hidden="true">{initials(guest.guestName)}</span>
        <div className="guest-copy"><h3>{guest.guestName}</h3><p className="event-muted">{guest.category} · {guest.allowedGuests} invited{guest.whatsapp?.reminderAt ? ` · reminded ${shortDate(guest.whatsapp.reminderAt)}` : guest.whatsapp?.invitationAt ? ` · WhatsApp opened ${shortDate(guest.whatsapp.invitationAt)}` : ''}</p></div>
        <span className={`chip ${RSVP_CHIP[rsvpOf(guest)]}`}><span className="chip-dot" aria-hidden="true" />{rsvpLabel(guest)}</span>
        <div className="event-guest-actions">
          {published ? guest.response ? <button type="button" onClick={() => copy(guest)}><Icon icon="lucide:link" aria-hidden="true" />Copy link</button> : kind === 'reminder' ? reminder : invite
            : <button type="button" disabled={removing} onClick={() => edit(guest)}><Icon icon="lucide:pencil" aria-hidden="true" />Edit</button>}
          <RowMenu label={`More actions for ${guest.guestName}`}>
            {published && <>
              {guest.response ? invite : <>{kind === 'reminder' ? invite : reminder}<button type="button" onClick={() => copy(guest)}><Icon icon="lucide:link" aria-hidden="true" />Copy link</button></>}
              <Link to={`/event-invite/${guest.token}`} target="_blank" rel="noreferrer"><Icon icon="lucide:external-link" aria-hidden="true" />Open invitation</Link>
              <button type="button" disabled={removing} onClick={() => edit(guest)}><Icon icon="lucide:pencil" aria-hidden="true" />Edit</button></>}
            <button type="button" className="is-danger" disabled={removing} onClick={() => remove(guest)}><Icon icon="lucide:trash-2" aria-hidden="true" />Remove</button>
          </RowMenu>
        </div>
      </li>
    })}</ul>}
    {!filtering && list?.pages > 1 && <nav className="pager" aria-label="Guest pages"><button type="button" disabled={page === 1 || busy} onClick={() => setPage(value => value - 1)}>Previous</button><span>Page {page} of {list.pages}</span><button type="button" disabled={page >= list.pages || busy} onClick={() => setPage(value => value + 1)}>Next</button></nav>}
    {editing && <Sheet key={editing.key || editing.id || 'new'} title={editing.id ? 'Edit guest' : 'Add a guest'} onClose={closeForm}>
      <form ref={form} className="event-form sheet-form" onChange={() => setDirty(true)} onSubmit={submit => { submit.preventDefault(); save(submit.nativeEvent.submitter?.value === 'another') }}>
        {editing.added && <p role="status" className="event-notice">{editing.added} saved. Add the next guest.</p>}
        {formError && <p role="alert" className="event-error">{formError}</p>}
        <fieldset className="event-form-fields" disabled={busy}>
          <label>Guest name<input name="guestName" required maxLength={160} defaultValue={editing.guestName || ''} data-autofocus autoComplete="off" /></label>
          <div className="event-field-grid is-paired"><label>People on this invitation<input name="allowedGuests" type="number" inputMode="numeric" min="1" max="10" step="1" required defaultValue={editing.allowedGuests || 1} /></label>
            <label>Category<select name="category" defaultValue={editing.category || 'Guest'}>{CATEGORIES.map(category => <option key={category}>{category}</option>)}</select></label></div>
          <label><span className="event-label-title">WhatsApp number <span>(optional, never shown to guests)</span></span><input name="phoneNumber" type="tel" inputMode="tel" maxLength={20} defaultValue={editing.phoneNumber || ''} placeholder="0803 000 0000 or +44 7700 900000" /></label>
        </fieldset>
        <div className="sheet-actions"><button type="submit" className="event-primary" disabled={busy}>{busy ? 'Saving…' : 'Save guest'}</button>
          {!editing.id && <button type="submit" value="another" disabled={busy}>Save and add another</button>}
          <button type="button" className="text-button" disabled={busy} onClick={closeForm}>Cancel</button></div>
      </form>
    </Sheet>}
    <UnsavedSetupDialog blocker={blocker} busy={busy || removing} dirty={dirty} error={formError} save={save} isCurrent={isCurrent} completed />
  </>
}
