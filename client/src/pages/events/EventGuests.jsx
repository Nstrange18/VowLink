import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { useConfirm } from '../../components/ui/alert-dialog'
import { useEventScope } from './eventScope'
import { DialogAlert, initials, RowMenu, Sheet } from './EventUi'
import UnsavedSetupDialog from './UnsavedSetupDialog'
import useEventLeaveGuard from './useEventLeaveGuard'
import EventGuestImport, { downloadFile } from './EventGuestImport'
import useErrorToast from '../../utils/useErrorToast'

const PAGE_SIZE = 25
const CATEGORIES = ['Guest', 'Family', 'Friend', 'Colleague', 'VIP']
const rsvpOf = guest => !guest.response ? 'awaiting' : guest.response.attending === 'Yes' ? 'accepted' : 'declined'
const rsvpLabel = guest => ({ awaiting: 'Awaiting reply', declined: 'Declined', accepted: `Attending: ${guest.response?.numberOfGuests}` })[rsvpOf(guest)]
const RSVP_CHIP = { awaiting: 'is-quiet', accepted: 'is-success', declined: 'is-danger' }
const shortDate = value => new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const shareText = (kind, guest, event, deadline, link) => kind === 'reminder'
  ? `Hello ${guest.guestName}, a gentle reminder to RSVP for ${event.shared.title}${deadline ? ` by ${new Date(deadline).toLocaleDateString(undefined, { dateStyle: 'long' })}` : ''}. Your personal invitation: ${link}`
  : `Hello ${guest.guestName}, you are invited to ${event.shared.title}. Open your personal invitation and RSVP here: ${link}`
// Group ideas that fit the occasion; organizers can type anything.
function groupIdeas(event) {
  if (event.type === 'wedding') return [`${event.wedding?.partner1Name || 'Partner one'}'s side`, `${event.wedding?.partner2Name || 'Partner two'}'s side`, 'Both sides']
  if (['conference', 'seminar', 'corporate'].includes(event.type)) return ['Speakers', 'Sponsors', 'Attendees', 'Press', 'Staff']
  if (['religious', 'community'].includes(event.type)) return ['Members', 'Visitors', 'Volunteers', 'Special guests']
  return ['Family', 'Close friends', 'Colleagues', 'Neighbours']
}
const searchable = guest => [guest.guestName, guest.email, guest.phoneNumber, guest.group].join(' ').toLowerCase()

function Capacity({ people, limit, plan, id }) {
  if (!limit) return null
  const share = Math.min(100, Math.round((people / limit) * 100))
  const left = Math.max(0, limit - people)
  return <section className={`capacity-meter${share >= 90 ? ' is-near' : ''}`} aria-label="Guest capacity">
    <div className="capacity-copy"><strong>{people} of {limit} people</strong>
      <span>{plan ? `${plan.label} plan · ${left} ${left === 1 ? 'place' : 'places'} left` : <>Free preparation · publish with a plan that covers your list. <Link to={`/events/${id}/plan`}>Compare plans</Link></>}</span></div>
    <div className="capacity-track" role="progressbar" aria-label="People invited" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={people}><span style={{ width: `${share}%` }} /></div>
  </section>
}

export default function EventGuests({ id, published, event, deadline, counts, limit, plan, onChanged }) {
  const isCurrent = useEventScope()
  const [confirm, confirmDialog] = useConfirm()
  const [list, setList] = useState(null)
  const [page, setPage] = useState(1)
  // Search and filters look across every page, so the full list is loaded
  // once, only when first needed.
  const [everyone, setEveryone] = useState(null)
  const [query, setQuery] = useState('')
  const [reply, setReply] = useState('all')
  const [category, setCategory] = useState('all')
  const [group, setGroup] = useState('all')
  const [selected, setSelected] = useState(() => new Set())
  const [error, setError] = useState('')
  const [formError, setFormError] = useState('')
  useErrorToast(error, { title: 'Guest list problem' })
  const [editing, setEditing] = useState(null)
  const [importing, setImporting] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)
  const form = useRef(null)
  const pending = useRef(null)
  const retry = useRef(null)
  const loadSequence = useRef(0)
  const blocker = useEventLeaveGuard(dirty, busy || removing, isCurrent)
  const filtering = Boolean(query.trim()) || reply !== 'all' || category !== 'all' || group !== 'all'
  const selecting = selected.size > 0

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
    if (!filtering || !guestId) { setEveryone(null); return }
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
    const values = { guestName: fields.guestName, allowedGuests: Number(fields.allowedGuests), category: fields.category, phoneNumber: fields.phoneNumber.trim(),
      email: fields.email.trim(), group: fields.group.trim(), greeting: fields.greeting.trim(), customMessage: fields.customMessage.trim() }
    if (editing.id) values.revision = editing.revision
    const fingerprint = JSON.stringify(values)
    if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, key: crypto.randomUUID() }
    setBusy(true); setFormError(''); setDiscarding(false)
    pending.current = (async () => {
      try {
        if (editing.id) await api.put(`/events/${id}/guests/${editing.id}`, values)
        else await api.post(`/events/${id}/guests`, values, { headers: { 'Idempotency-Key': retry.current.key } })
        if (!isCurrent()) return false
        // Ready for the next guest straight away; the list catches up behind the form.
        setDirty(false); setBusy(false); retry.current = null
        setEditing(another === true ? { added: values.guestName, category: values.category, group: values.group, key: crypto.randomUUID() } : null)
        toast.success(editing.id ? 'Guest updated' : 'Guest saved', { description: `${values.guestName} is on your guest list.` }); refresh(editing.id); return true
      } catch (err) {
        if (isCurrent()) setFormError(err.response?.status >= 500 ? 'This guest could not be saved because of a server problem. Your details are still here. Please try again.'
          : err.response?.data?.message || 'Save interrupted. Your edits are still here.')
        return false
      } finally { pending.current = null; if (isCurrent()) setBusy(false) }
    })()
    return pending.current
  }
  async function removeGuests(guests) {
    if (removing || !guests.length) return
    const one = guests.length === 1
    const ok = await confirm({ tone: 'danger', title: one ? `Remove ${guests[0].guestName}?` : `Remove ${guests.length} guests?`, confirmLabel: one ? 'Remove guest' : `Remove ${guests.length} guests`,
      description: `${one ? 'Their invitation link stops working' : 'Their invitation links stop working'} straight away and any responses are excluded from your counts. This cannot be undone.` })
    if (!ok || !isCurrent()) return
    setRemoving(true); setError('')
    let failed = 0
    for (const guest of guests) {
      try { await api.delete(`/events/${id}/guests/${guest.id}`, { data: { revision: guest.revision } }) } catch { failed++ }
      if (!isCurrent()) return
    }
    setSelected(new Set())
    if (failed) toast.error(`${failed} ${failed === 1 ? 'guest' : 'guests'} could not be removed`, { description: 'Reload the list and try again.' })
    if (guests.length > failed) toast.success(one ? 'Guest removed' : `${guests.length - failed} guests removed`, { description: 'Invitation access revoked.' })
    if (one && !failed) await refresh(guests[0].id, true); else { setEveryone(null); await refresh() }
    if (isCurrent()) setRemoving(false)
  }
  function edit(guest = {}) { setEditing(guest); setDirty(false); setError(''); setFormError(''); setDiscarding(false) }
  function closeForm(force = false) {
    if (busy) return
    if (dirty && !force) { setDiscarding(true); return }
    setEditing(null); setDirty(false); setFormError(''); setDiscarding(false)
  }
  // Opens the organizer's own WhatsApp with a prepared message. Nothing is sent
  // by VowLink; the server records the share and enforces reminder cooldowns.
  async function share(guest, kind) {
    const tab = window.open('', '_blank')
    setError('')
    try {
      const response = await api.post(`/events/${id}/guests/${guest.id}/whatsapp-share`, { kind })
      const text = shareText(kind, guest, event, deadline, `${window.location.origin}/event-invite/${guest.token}`)
      const url = `https://wa.me/${response.data.phoneNumber || ''}?text=${encodeURIComponent(text)}`
      if (tab) { tab.opener = null; tab.location.href = url } else window.open(url, '_blank', 'noopener')
      if (isCurrent()) { toast.success(`WhatsApp opened for ${guest.guestName}. Press send in WhatsApp to deliver it.`); await refresh(guest.id) }
    } catch (err) { tab?.close(); if (isCurrent()) setError(err.response?.data?.message || 'Could not prepare the WhatsApp message.') }
  }
  async function copy(guest) {
    setError('')
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/event-invite/${guest.token}`)
      if (isCurrent()) toast.success(`Invitation link copied for ${guest.guestName}.`)
    } catch { if (isCurrent()) setError('Could not copy the link. Open the invitation and copy its address instead.') }
  }
  async function exportList() {
    try { await downloadFile(`/events/${id}/guests/export`, `${event.shared.title.replace(/[^\w-]+/g, '-').toLowerCase() || 'event'}-guests.csv`); toast.success('Guest list exported', { description: 'Includes RSVP status, attendance and personal links.' }) }
    catch { toast.error('Could not export the guest list', { description: 'Please try again.' }) }
  }

  const text = query.trim().toLowerCase()
  const shown = filtering ? everyone?.filter(guest => (reply === 'all' || rsvpOf(guest) === reply) && (category === 'all' || guest.category === category)
    && (group === 'all' || (group === '' ? !guest.group : guest.group === group)) && (!text || searchable(guest).includes(text))) : list?.guests
  const groups = useMemo(() => [...new Set([...(everyone || list?.guests || []).map(guest => guest.group).filter(Boolean)])].sort(), [everyone, list])
  const ideas = useMemo(() => [...new Set([...groupIdeas(event), ...groups])], [event, groups])
  const allShown = Boolean(shown?.length) && shown.every(guest => selected.has(guest.id))
  const toggle = guestId => setSelected(current => { const next = new Set(current); if (next.has(guestId)) next.delete(guestId); else next.add(guestId); return next })
  const selectedGuests = (everyone || list?.guests || []).filter(guest => selected.has(guest.id))
  return <>
    <Capacity people={counts?.invited || 0} limit={limit} plan={plan} id={id} />
    <div className="list-toolbar">
      <div className="event-section-heading"><h2>Guest list {list && <span>({list.total})</span>}</h2>
        <div className="guest-actions">
          <button type="button" className="btn" onClick={() => setImporting(true)}><Icon icon="lucide:file-up" aria-hidden="true" />Import CSV</button>
          {list?.total > 0 && <button type="button" className="btn" onClick={exportList}><Icon icon="lucide:file-down" aria-hidden="true" />Export</button>}
          <button type="button" className="event-primary" onClick={() => edit()}><Icon icon="lucide:user-plus" aria-hidden="true" />Add guest</button>
        </div></div>
      {!published && list?.total > 0 && <p className="event-notice guest-links-notice"><Icon icon="lucide:link-2-off" aria-hidden="true" /><span>Guest links are currently unavailable. <Link to={`/events/${id}/invitation`}>Review invitation publishing</Link> before sharing.</span></p>}
      {list?.total > 0 && <div className="filter-row guest-filters" role="search" aria-label="Guest list">
        <label className="search-wrap"><Icon icon="lucide:search" aria-hidden="true" /><input type="search" className="search-field" aria-label="Search guests" placeholder="Search name, email, phone or group" value={query} onChange={e => setQuery(e.target.value)} /></label>
        <label className="select-field"><span className="sr-only">Category</span><select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)}><option value="all">All categories</option>{CATEGORIES.map(item => <option key={item}>{item}</option>)}</select></label>
        <label className="select-field"><span className="sr-only">Group</span><select aria-label="Group" value={group} onChange={e => setGroup(e.target.value)}><option value="all">All groups</option><option value="">No group</option>{groups.map(item => <option key={item}>{item}</option>)}</select></label>
      </div>}
    </div>
    {!published && list?.total === 0 && <p className="event-notice">Guest links are currently unavailable. <Link to={`/events/${id}/invitation`}>Review invitation publishing</Link> before sharing.</p>}
    {list?.total > 0 && <div className={`list-head${selecting ? ' is-selecting' : ''}`}>
      <div className="list-head-left">
        {shown?.length > 0 && <label className="select-all"><input type="checkbox" checked={allShown} onChange={() => setSelected(allShown ? new Set() : new Set(shown.map(guest => guest.id)))} aria-label={allShown ? 'Clear selection' : 'Select all shown guests'} />{selecting ? `${selected.size} selected` : 'Select all'}</label>}
        {selecting ? <><button type="button" className="text-button" onClick={() => setSelected(new Set())}>Clear</button>
          <button type="button" className="btn is-danger-outline" disabled={removing} onClick={() => removeGuests(selectedGuests)}><Icon icon="lucide:trash-2" aria-hidden="true" />Remove selected</button></>
          : shown && <span className="list-count">{filtering ? `${shown.length} shown` : `${list.total} ${list.total === 1 ? 'invitation' : 'invitations'}`}</span>}
      </div>
      <div className="segmented" role="group" aria-label="Filter by reply">{[['all', 'All', list.total], ['awaiting', 'Awaiting', counts?.awaiting], ['accepted', 'Attending', counts?.accepted], ['declined', 'Declined', counts?.declined]].map(([key, label, count]) =>
        <button key={key} type="button" aria-pressed={reply === key} onClick={() => setReply(key)}>{label}{count !== undefined && <small>{count}</small>}</button>)}</div>
    </div>}
    {!shown && !error && <p role="status" className="event-muted">{filtering ? 'Searching the guest list…' : 'Loading guests…'}</p>}
    {list?.total === 0 && <section className="event-panel empty-state"><Icon icon="lucide:users" aria-hidden="true" /><h2>Your guest list starts here</h2><p className="event-muted">Add one invitation per household or guest, with an allowance of up to ten people, or import a spreadsheet. Links stay private until you publish this event’s invitation.</p>
      <div className="empty-actions"><button type="button" className="event-primary" onClick={() => edit()}><Icon icon="lucide:user-plus" aria-hidden="true" />Add your first guest</button><button type="button" className="btn" onClick={() => setImporting(true)}><Icon icon="lucide:file-up" aria-hidden="true" />Import a CSV</button></div></section>}
    {filtering && shown?.length === 0 && <p role="status" className="event-notice">No guests match. <button type="button" className="text-button" onClick={() => { setQuery(''); setReply('all'); setCategory('all'); setGroup('all') }}>Clear search</button></p>}
    {shown?.length > 0 && <ul className={`event-guest-list${selecting ? ' is-selecting' : ''}`}>{shown.map(guest => {
      const kind = guest.whatsapp?.invitationAt && !guest.response ? 'reminder' : 'invitation'
      const invite = <button type="button" key="invite" onClick={() => share(guest, 'invitation')}><Icon icon="lucide:message-circle" aria-hidden="true" />WhatsApp invite</button>
      const reminder = <button type="button" key="reminder" onClick={() => share(guest, 'reminder')}><Icon icon="lucide:bell-ring" aria-hidden="true" />WhatsApp reminder</button>
      return <li className={`event-panel guest-row${selected.has(guest.id) ? ' is-selected' : ''}`} key={guest.id}>
        <label className="avatar guest-pick" title={`Select ${guest.guestName}`}><input type="checkbox" checked={selected.has(guest.id)} onChange={() => toggle(guest.id)} aria-label={`Select ${guest.guestName}`} />
          <span className="guest-initials" aria-hidden="true">{initials(guest.guestName)}</span><Icon icon="lucide:check" className="guest-tick" aria-hidden="true" /></label>
        <div className="guest-copy"><h3>{guest.guestName}{(guest.greeting || guest.customMessage) && <Icon icon="lucide:feather" className="personal-mark" aria-label="Personalised" />}</h3>
          <p className="event-muted">{[guest.category, guest.group, `${guest.allowedGuests} invited`, guest.source === 'registration' ? 'Registered' : guest.source === 'import' ? 'Imported' : ''].filter(Boolean).join(' · ')}{guest.whatsapp?.reminderAt ? ` · reminded ${shortDate(guest.whatsapp.reminderAt)}` : guest.whatsapp?.invitationAt ? ` · WhatsApp opened ${shortDate(guest.whatsapp.invitationAt)}` : ''}</p>
          {(guest.email || guest.phoneNumber) && <p className="guest-contact">{[guest.email, guest.phoneNumber && `+${guest.phoneNumber}`].filter(Boolean).join(' · ')}</p>}</div>
        <span className={`chip ${RSVP_CHIP[rsvpOf(guest)]}`}><span className="chip-dot" aria-hidden="true" />{rsvpLabel(guest)}</span>
        <div className="event-guest-actions">
          {published ? guest.response ? <button type="button" onClick={() => copy(guest)}><Icon icon="lucide:link" aria-hidden="true" />Copy link</button> : kind === 'reminder' ? reminder : invite
            : <button type="button" disabled={removing} onClick={() => edit(guest)}><Icon icon="lucide:pencil" aria-hidden="true" />Edit</button>}
          <RowMenu label={`More actions for ${guest.guestName}`}>
            {published && <>
              {guest.response ? invite : <>{kind === 'reminder' ? invite : reminder}<button type="button" onClick={() => copy(guest)}><Icon icon="lucide:link" aria-hidden="true" />Copy link</button></>}
              <Link to={`/event-invite/${guest.token}`} target="_blank" rel="noreferrer"><Icon icon="lucide:external-link" aria-hidden="true" />Open invitation</Link>
              <button type="button" disabled={removing} onClick={() => edit(guest)}><Icon icon="lucide:pencil" aria-hidden="true" />Edit</button></>}
            <button type="button" className="is-danger" disabled={removing} onClick={() => removeGuests([guest])}><Icon icon="lucide:trash-2" aria-hidden="true" />Remove</button>
          </RowMenu>
        </div>
      </li>
    })}</ul>}
    {!filtering && list?.pages > 1 && <nav className="pager" aria-label="Guest pages"><button type="button" disabled={page === 1 || busy} onClick={() => setPage(value => value - 1)}>Previous</button><span>Page {page} of {list.pages}</span><button type="button" disabled={page >= list.pages || busy} onClick={() => setPage(value => value + 1)}>Next</button></nav>}
    {editing && <Sheet key={editing.key || editing.id || 'new'} title={editing.id ? 'Edit guest' : 'Add a guest'} onClose={() => closeForm()}>
      <form ref={form} className="event-form sheet-form" onChange={() => { setDirty(true); setDiscarding(false) }} onSubmit={submit => { submit.preventDefault(); save(submit.nativeEvent.submitter?.value === 'another') }}>
        {editing.added && <p role="status" className="event-notice">{editing.added} saved. Add the next guest.</p>}
        <DialogAlert title="Guest not saved">{formError}</DialogAlert>
        <fieldset className="event-form-fields" disabled={busy}>
          <label>Guest name<input name="guestName" required maxLength={160} defaultValue={editing.guestName || ''} data-autofocus autoComplete="off" /></label>
          <div className="event-field-grid is-paired"><label>People on this invitation<input name="allowedGuests" type="number" inputMode="numeric" min="1" max="10" step="1" required defaultValue={editing.allowedGuests || 1} /></label>
            <label>Category<select name="category" defaultValue={editing.category || 'Guest'}>{CATEGORIES.map(item => <option key={item}>{item}</option>)}</select></label></div>
          <label><span className="event-label-title">Group <span>(optional)</span></span><input name="group" maxLength={60} list="guest-group-ideas" defaultValue={editing.group || ''} placeholder={groupIdeas(event).slice(0, 2).join(', ')} autoComplete="off" /></label>
          <datalist id="guest-group-ideas">{ideas.map(item => <option key={item} value={item} />)}</datalist>
          <div className="event-field-grid is-paired">
            <label><span className="event-label-title">WhatsApp number <span>(optional)</span></span><input name="phoneNumber" type="tel" inputMode="tel" maxLength={20} defaultValue={editing.phoneNumber || ''} placeholder="0803 000 0000" /></label>
            <label><span className="event-label-title">Email <span>(optional)</span></span><input name="email" type="email" inputMode="email" maxLength={254} defaultValue={editing.email || ''} placeholder="name@example.com" autoComplete="off" /></label></div>
          <p className="field-hint">Contact details are never shown to guests.</p>
          <details className="personal-fields" open={Boolean(editing.greeting || editing.customMessage)}>
            <summary><Icon icon="lucide:feather" aria-hidden="true" />Personal greeting and note</summary>
            <label><span className="event-label-title">Greeting <span>(optional, replaces “Dear {'{name}'},”)</span></span><input name="greeting" maxLength={160} defaultValue={editing.greeting || ''} placeholder="Dear Aunty Bisi," /></label>
            <label><span className="event-label-title">Personal note <span>(optional)</span></span><textarea name="customMessage" rows={3} maxLength={1000} defaultValue={editing.customMessage || ''} placeholder="A line just for this guest" /></label>
          </details>
        </fieldset>
        {discarding && <div className="inline-confirm" role="alertdialog" aria-label="Discard guest edits?"><p><strong>Discard your changes?</strong> What you typed for this guest will be lost.</p>
          <div><button type="button" className="text-button" onClick={() => setDiscarding(false)}>Keep editing</button><button type="button" className="btn is-danger-outline" onClick={() => closeForm(true)}>Discard</button></div></div>}
        <div className="sheet-actions"><button type="submit" className="event-primary" disabled={busy}>{busy ? 'Saving…' : 'Save guest'}</button>
          {!editing.id && <button type="submit" value="another" disabled={busy}>Save and add another</button>}
          <button type="button" className="text-button" disabled={busy} onClick={() => closeForm()}>Cancel</button></div>
      </form>
    </Sheet>}
    {importing && <EventGuestImport id={id} event={event} onClose={() => setImporting(false)} onImported={() => { setEveryone(null); setPage(1); refresh() }} />}
    {confirmDialog}
    <UnsavedSetupDialog blocker={blocker} busy={busy || removing} dirty={dirty} error={formError} save={save} isCurrent={isCurrent} completed />
  </>
}
