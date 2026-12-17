import { eventMeta, scheduleShort, scheduleTitle } from './eventCatalog'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { useEventScope } from './eventScope'
import UnsavedSetupDialog from './UnsavedSetupDialog'
import useEventLeaveGuard from './useEventLeaveGuard'
import { initials, LoadFailed, SaveBar } from './EventUi'
import UiGlyph from './UiGlyph'
import { useConfirm } from '../../components/ui/alert-dialog'
import useErrorToast from '../../utils/useErrorToast'
import { toast } from '../../utils/toast'
import { formatEventTime } from './eventTime'

// Shared loader for /events/:id/content. Content saves are revisioned against
// the event, so every editor keeps the latest event revision it received.
function useEventContent(id) {
  const isCurrent = useEventScope()
  const [state, setState] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let active = true
    api.get(`/events/${id}/content`).then(response => {
      if (active && isCurrent() && String(response.data.event.id) === String(id)) { setState(response.data); setError('') }
    }).catch(err => { if (active && isCurrent()) setError(err.response?.data?.message || 'Could not load this section.') })
    return () => { active = false }
  }, [id, isCurrent, reload])
  return { state, setState, error, retry: () => setReload(value => value + 1), isCurrent }
}
function LoadState({ error, retry }) {
  useErrorToast(error, { title: 'Could not load this section', retry })
  if (error) return <LoadFailed retry={retry} />
  return <div className="event-panel event-skeleton" role="status" aria-label="Loading section"><span /><span /><span /></div>
}
// Locked tools explain themselves and expose no action that pretends to work.
// reason comes from the server's feature map: plan_required (unpaid event),
// upgrade_required (paid plan without this tool) or decision_required.
export function FeatureLocked({ title, plans, reason, children }) {
  const { id } = useParams()
  const heading = reason === 'plan_required' ? `${title} is included in ${plans}` : reason === 'upgrade_required' ? `${title} is not in this event’s plan` : `${title} is not available for new events yet`
  return <section className="event-panel event-locked" aria-labelledby="locked-title">
    <span className="event-icon" aria-hidden="true"><Icon icon="lucide:lock" /></span>
    <div><h2 id="locked-title">{heading}</h2>
      <p className="event-muted">{reason === 'upgrade_required' ? `This event’s plan was activated without it, and plan changes are not available yet. ${children}` : children} Plans bought for another wedding do not transfer to this event.</p>
      {reason === 'plan_required' && <Link className="event-primary event-inline-cta" to={`/events/${id}/plan`}><Icon icon="lucide:sparkles" aria-hidden="true" />Compare plans</Link>}</div>
  </section>
}
function useSaver({ id, path, state, setState, isCurrent, payload, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const pending = useRef(null)
  const save = useCallback(() => {
    if (pending.current) return pending.current
    setBusy(true); setError(''); setNotice('')
    pending.current = (async () => {
      try {
        const response = await api.put(`/events/${id}/${path}`, { revision: state.event.revision, ...payload() })
        if (!isCurrent()) return false
        setState(response.data); onSaved(response.data); setNotice('Saved. Your invitation now shows these changes.'); return true
      } catch (err) { if (isCurrent()) setError(err.response?.data?.message || 'Save interrupted. Your edits are still here.'); return false }
      finally { pending.current = null; if (isCurrent()) setBusy(false) }
    })()
    return pending.current
  }, [id, path, state, setState, isCurrent, payload, onSaved])
  return { busy, error, notice, setNotice, save }
}

const SCHEDULE_LIMIT = 20
const blankItem = (title = '') => ({ title, startTime: '', endTime: '', nextDay: false, endsNextDay: false, location: '', description: '' })
const strip = item => Object.fromEntries(Object.entries(item).filter(([field]) => !['key', 'endInvalid'].includes(field)))
const endsBeforeStart = item => Boolean(item.startTime && item.endTime && item.endTime <= item.startTime)
// Same rules as the server, so the organizer hears about a wrong time before saving.
const scheduleProblem = items => {
  for (const item of items) {
    const name = item.title.trim()
    if (!item.endTime) continue
    if (item.endTime === item.startTime) return `“${name}” starts and ends at the same time. Change the end time or leave it empty.`
    if (endsBeforeStart(item) && !item.endsNextDay) return item.nextDay
      ? `“${name}” ends before it starts. Correct the times.`
      : `“${name}” starts at ${formatEventTime(item.startTime)} but ends at ${formatEventTime(item.endTime)}. Correct the times, or turn on “Ends the next day”.`
  }
  return ''
}
// Offered only where it can be true: the small hours, or a morning after an evening moment.
const mayBeNextDay = (item, items) => Boolean(item.nextDay || (item.startTime && (item.startTime < '06:00' || (item.startTime < '12:00' && items.some(other => other.startTime >= '18:00')))))
const startsTogether = (a, b) => Boolean(a && b && a.startTime && a.startTime === b.startTime && Boolean(a.nextDay) === Boolean(b.nextDay))
// Place and notes stay folded until a moment uses them, which keeps the list short on phones.
function MomentExtras({ item, children }) {
  const [open, setOpen] = useState(Boolean(item.location || item.description))
  return <details className="extras" open={open} onToggle={event => setOpen(event.currentTarget.open)}><summary>Place and notes</summary><div className="extras-fields">{children}</div></details>
}
export function ScheduleEditor({ id, type }) {
  const { state, setState, error: loadError, retry, isCurrent } = useEventContent(id)
  const [items, setItems] = useState(null)
  const [saved, setSaved] = useState('')
  const keys = useRef(0)
  useEffect(() => {
    if (!state || items) return
    const loaded = state.content.schedule.map(item => ({ ...blankItem(), ...item, key: keys.current++ }))
    setItems(loaded); setSaved(JSON.stringify(loaded.map(strip)))
  }, [state, items])
  const dirty = items !== null && JSON.stringify(items.map(strip)) !== saved
  const payload = useCallback(() => ({ items: items.map(strip).map(item => ({ ...item, endTime: item.endTime || undefined, nextDay: item.nextDay || undefined, endsNextDay: (item.endTime && item.endsNextDay) || undefined })) }), [items])
  const onSaved = useCallback(data => { const next = data.content.schedule.map(item => ({ ...blankItem(), ...item, key: keys.current++ })); setItems(next); setSaved(JSON.stringify(next.map(strip))) }, [])
  const { busy, error, notice, setNotice, save } = useSaver({ id, path: 'schedule', state, setState, isCurrent, payload, onSaved })
  const blocker = useEventLeaveGuard(dirty, busy, isCurrent)
  if (!state || !items) return <LoadState error={loadError} retry={retry} />
  const label = scheduleShort(type).toLowerCase()
  const presets = eventMeta(type).presets
  const change = (key, field, value) => { setNotice(''); setItems(current => current.map(item => {
    if (item.key !== key) return item
    const next = { ...item, [field]: value }
    // “Ends the next day” only makes sense while the end is earlier than the start.
    if (next.nextDay || !endsBeforeStart(next) || next.endTime === next.startTime) next.endsNextDay = false
    return next
  })) }
  const submit = () => {
    const problem = scheduleProblem(items)
    if (problem) { toast.error(problem); return Promise.resolve(false) }
    return save()
  }
  const move = (index, offset) => setItems(current => { const next = [...current]; const [item] = next.splice(index, 1); next.splice(index + offset, 0, item); return next })
  const add = title => { setNotice(''); setItems(current => [...current, { ...blankItem(title), key: keys.current++ }]) }
  return <>
    <form id="schedule-form" className="event-panel event-form" onSubmit={event => { event.preventDefault(); if (event.currentTarget.reportValidity()) submit() }}>
      <div className="event-form-heading"><h2>{scheduleTitle(type)}</h2><p>Guests see these moments in time order on their invitation. Times use the event’s timezone. {items.length} / {SCHEDULE_LIMIT} items.</p></div>
      <fieldset className="event-form-fields" disabled={busy}>
        {items.length === 0 && <p className="event-muted">No {label} yet. Start with a suggestion below or add your own moment.</p>}
        <ol className="event-schedule-editor">{items.map((item, index) => <li key={item.key} className="event-schedule-item">
          <div className="event-schedule-item-head"><strong>{index + 1}. {item.title.trim() || 'New moment'}</strong><div className="event-inline-actions">
            {startsTogether(items[index - 1], item) && <button type="button" aria-label={`Move ${item.title || 'item'} up`} onClick={() => move(index, -1)}><UiGlyph name="up" /></button>}
            {startsTogether(item, items[index + 1]) && <button type="button" aria-label={`Move ${item.title || 'item'} down`} onClick={() => move(index, 1)}><UiGlyph name="down" /></button>}
            <button type="button" aria-label={`Remove ${item.title || 'item'}`} onClick={() => { setNotice(''); setItems(current => current.filter(entry => entry.key !== item.key)) }}><UiGlyph name="trash" /></button></div></div>
          <div className="moment-fields"><label>Title<input required maxLength={120} value={item.title} onChange={e => change(item.key, 'title', e.target.value)} /></label>
            <label>Starts<input type="time" required value={item.startTime} onChange={e => change(item.key, 'startTime', e.target.value)} /></label><label><span className="event-label-title">Ends <span>(optional)</span></span><input type="time" value={item.endTime || ''} onChange={e => change(item.key, 'endTime', e.target.value)} /></label></div>
          {(mayBeNextDay(item, items) || endsBeforeStart(item)) && <div className="moment-days">
            {mayBeNextDay(item, items) && <label className="event-check"><input type="checkbox" role="switch" checked={Boolean(item.nextDay)} onChange={e => change(item.key, 'nextDay', e.target.checked)} />On the next day</label>}
            {endsBeforeStart(item) && item.endTime !== item.startTime && !item.nextDay && <label className="event-check"><input type="checkbox" role="switch" checked={Boolean(item.endsNextDay)} onChange={e => change(item.key, 'endsNextDay', e.target.checked)} />Ends the next day</label>}
            {endsBeforeStart(item) && !item.endsNextDay && <p className="event-muted event-field-hint">{item.endTime === item.startTime ? 'The end is the same as the start.' : 'The end is earlier than the start.'}{item.endInvalid && ' Guests don’t see this end time until you correct it.'}</p>}
          </div>}
          <MomentExtras item={item}><label><span className="event-label-title">Location <span>(optional)</span></span><input maxLength={200} value={item.location} onChange={e => change(item.key, 'location', e.target.value)} /></label>
            <label><span className="event-label-title">Description <span>(optional)</span></span><textarea maxLength={500} rows={2} value={item.description} onChange={e => change(item.key, 'description', e.target.value)} /></label></MomentExtras>
        </li>)}</ol>
        <div className="event-chip-row" role="group" aria-label="Add a moment">{presets.map(preset => <button type="button" key={preset} disabled={items.length >= SCHEDULE_LIMIT} onClick={() => add(preset)}><Icon icon="lucide:plus" aria-hidden="true" />{preset}</button>)}<button type="button" disabled={items.length >= SCHEDULE_LIMIT} onClick={() => add('')}><Icon icon="lucide:plus" aria-hidden="true" />Custom moment</button></div>
      </fieldset>
    </form>
    <SaveBar form="schedule-form" busy={busy} dirty={dirty} notice={notice} error={error} label={`Save ${label}`} />
    <UnsavedSetupDialog blocker={blocker} busy={busy} dirty={dirty} error={error} save={submit} isCurrent={isCurrent} completed />
  </>
}

const FAQ_LIMITS = { items: 10, question: 200, answer: 1500 }
const snapshot = value => JSON.stringify({ enabled: value.enabled, items: value.items.map(({ question, answer }) => ({ question, answer })) })
export function FaqEditor({ id }) {
  const { state, setState, error: loadError, retry, isCurrent } = useEventContent(id)
  const [faq, setFaq] = useState(null)
  const [saved, setSaved] = useState('')
  const keys = useRef(0)
  useEffect(() => {
    if (!state || faq) return
    const loaded = { enabled: state.content.faq.enabled, items: state.content.faq.items.map(item => ({ ...item, key: keys.current++ })) }
    setFaq(loaded); setSaved(snapshot(loaded))
  }, [state, faq])
  const dirty = faq !== null && snapshot(faq) !== saved
  const payload = useCallback(() => ({ enabled: faq.enabled, items: faq.items.map(({ question, answer }) => ({ question: question.trim(), answer: answer.trim() })) }), [faq])
  const onSaved = useCallback(data => { const next = { enabled: data.content.faq.enabled, items: data.content.faq.items.map(item => ({ ...item, key: keys.current++ })) }; setFaq(next); setSaved(snapshot(next)) }, [])
  const { busy, error, notice, setNotice, save } = useSaver({ id, path: 'faq', state, setState, isCurrent, payload, onSaved })
  const blocker = useEventLeaveGuard(dirty, busy, isCurrent)
  if (!state || !faq) return <LoadState error={loadError} retry={retry} />
  const change = (key, field, value) => { setNotice(''); setFaq(current => ({ ...current, items: current.items.map(item => item.key === key ? { ...item, [field]: value } : item) })) }
  return <>
    <form id="faq-form" className="event-panel event-form" onSubmit={submit => { submit.preventDefault(); if (submit.currentTarget.reportValidity()) save() }}>
      <div className="event-form-heading"><h2>Frequently asked questions</h2><p>Answer parking, dress code and timing questions before guests ask. {faq.items.length} / {FAQ_LIMITS.items} questions.</p></div>
      <fieldset className="event-form-fields" disabled={busy}>
        <label className="event-check"><input type="checkbox" checked={faq.enabled} onChange={e => { setNotice(''); setFaq({ ...faq, enabled: e.target.checked }) }} />Show FAQ on the invitation</label>
        {faq.enabled && faq.items.length === 0 && <p className="event-muted">Add at least one question to show the FAQ.</p>}
        <ol className="event-schedule-editor">{faq.items.map((item, index) => <li key={item.key} className="event-schedule-item">
          <div className="event-schedule-item-head"><strong>Question {index + 1}</strong><div className="event-inline-actions"><button type="button" aria-label={`Remove question ${index + 1}`} onClick={() => { setNotice(''); setFaq(current => ({ ...current, items: current.items.filter(entry => entry.key !== item.key) })) }}><UiGlyph name="trash" /></button></div></div>
          <label>Question<input required maxLength={FAQ_LIMITS.question} value={item.question} onChange={e => change(item.key, 'question', e.target.value)} /><span>{item.question.length} / {FAQ_LIMITS.question}</span></label>
          <label>Answer<textarea required maxLength={FAQ_LIMITS.answer} rows={3} value={item.answer} onChange={e => change(item.key, 'answer', e.target.value)} /><span>{item.answer.length} / {FAQ_LIMITS.answer}</span></label>
        </li>)}</ol>
        <button type="button" className="event-secondary" disabled={faq.items.length >= FAQ_LIMITS.items} onClick={() => { setNotice(''); setFaq(current => ({ ...current, items: [...current.items, { question: '', answer: '', key: keys.current++ }] })) }}><Icon icon="lucide:plus" aria-hidden="true" />Add question</button>
      </fieldset>
    </form>
    <SaveBar form="faq-form" busy={busy} dirty={dirty} disabled={faq.enabled && !faq.items.length} notice={notice} error={error} label="Save FAQ" />
    <UnsavedSetupDialog blocker={blocker} busy={busy} dirty={dirty} error={error} save={save} isCurrent={isCurrent} completed />
  </>
}

export const readImage = file => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file) })
export function GalleryManager({ id, type }) {
  const { state, setState, error: loadError, retry, isCurrent } = useEventContent(id)
  const [confirm, confirmElement] = useConfirm()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useErrorToast(error, { title: 'Gallery not updated' })
  const input = useRef(null)
  if (!state) return <LoadState error={loadError} retry={retry} />
  if (!state.content.features.gallery.available) return <FeatureLocked title="Photo gallery" plans="Plus (5 photos) and Pro (15 photos)" reason={state.content.features.gallery.reason}>Share your favourite photos on the invitation.</FeatureLocked>
  const { photos, maxPhotos } = state.content.gallery
  async function upload(files) {
    const chosen = [...files].slice(0, maxPhotos - photos.length)
    if (!chosen.length) return
    setBusy(true); setError(''); setNotice('')
    let added = 0
    for (const file of chosen) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) { setError(`${file.name} was skipped. Use JPEG, PNG or WebP images up to 5 MB.`); continue }
      try { const response = await api.post(`/events/${id}/gallery`, { image: await readImage(file) }); if (!isCurrent()) return; setState(response.data); added += 1 }
      catch (err) { if (isCurrent()) setError(err.response?.data?.message || `Could not upload ${file.name}.`) }
    }
    if (isCurrent()) { setBusy(false); if (added) setNotice(`${added} photo${added === 1 ? '' : 's'} added to the gallery.`); if (input.current) input.current.value = '' }
  }
  async function remove(photo, index) {
    if (busy || !await confirm({ title: `Remove photo ${index + 1} from the gallery?`, description: 'Guests will no longer see it. This cannot be undone.', confirmLabel: 'Remove photo', tone: 'danger' })) return
    setBusy(true); setError(''); setNotice('')
    try { const response = await api.delete(`/events/${id}/gallery/${photo.id}`); if (isCurrent()) { setState(response.data); setNotice('Photo removed.') } }
    catch (err) { if (isCurrent()) setError(err.response?.data?.message || 'Could not remove the photo.') }
    finally { if (isCurrent()) setBusy(false) }
  }
  return <>
    {confirmElement}
    {notice && <p role="status" className="event-notice">{notice}</p>}
    <section className="event-panel">
      <div className="event-section-heading"><div><h2>Photo gallery</h2><p className="event-muted">{photos.length} / {maxPhotos} photos · JPEG, PNG or WebP up to 5 MB each. {type === 'wedding' ? 'Share your story with your guests.' : type === 'birthday' ? 'Share favourite moments of the guest of honour.' : 'Share highlights with your guests.'}</p></div>
        <label className={`event-primary event-upload${busy || photos.length >= maxPhotos ? ' is-disabled' : ''}`}><Icon icon="lucide:image-plus" aria-hidden="true" />{busy ? 'Working…' : 'Add photos'}<input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy || photos.length >= maxPhotos} onChange={e => upload(e.target.files)} /></label></div>
      {photos.length === 0 ? <div className="empty-state"><Icon icon="lucide:images" aria-hidden="true" /><p className="event-muted">No photos yet. The gallery stays hidden on the invitation until you add one.</p></div>
        : <ul className="event-photo-grid">{photos.map((photo, index) => <li key={photo.id}><img src={photo.url} alt={`Gallery photo ${index + 1}`} loading="lazy" /><button type="button" disabled={busy} onClick={() => remove(photo, index)} aria-label={`Remove gallery photo ${index + 1}`}><UiGlyph name="trash" />Remove</button></li>)}</ul>}
    </section>
  </>
}

export function WishesManager({ id }) {
  const { state, setState, error: loadError, retry, isCurrent } = useEventContent(id)
  const [wishes, setWishes] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useErrorToast(error, { title: 'Wishes not updated' })
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let active = true
    api.get(`/events/${id}/wishes`).then(response => { if (active && isCurrent()) setWishes(response.data.wishes) })
      .catch(err => { if (active && isCurrent()) setError(err.response?.data?.message || 'Could not load wishes.') })
    return () => { active = false }
  }, [id, isCurrent, reload])
  if (!state) return <LoadState error={loadError} retry={retry} />
  const settings = state.content.wishes
  async function saveSettings(patch) {
    setBusy(true); setError(''); setNotice('')
    try { const response = await api.put(`/events/${id}/wishes/settings`, { revision: state.event.revision, ...settings, ...patch }); if (isCurrent()) { setState(response.data); setNotice('Wish wall settings saved.') } }
    catch (err) { if (isCurrent()) setError(err.response?.data?.message || 'Could not save wish wall settings.') }
    finally { if (isCurrent()) setBusy(false) }
  }
  async function moderate(wish, status) {
    setBusy(true); setError(''); setNotice('')
    try { await api.patch(`/events/${id}/wishes/${wish.id}`, { status }); if (isCurrent()) { setNotice(status === 'approved' ? `Wish from ${wish.guestName} is now visible.` : `Wish from ${wish.guestName} is hidden.`); setReload(value => value + 1) } }
    catch (err) { if (isCurrent()) { setError(err.response?.data?.message || 'Could not update the wish.'); setReload(value => value + 1) } }
    finally { if (isCurrent()) setBusy(false) }
  }
  const visible = wish => settings.requireApproval ? wish.status === 'approved' : wish.status !== 'hidden'
  return <>
    {notice && <p role="status" className="event-notice">{notice}</p>}
    <section className="event-panel event-form">
      <div className="event-form-heading"><h2>Wish wall</h2><p>Guests leave a message when they RSVP. Wishes are shown under the guest name you entered, never a name typed by the guest.</p></div>
      <fieldset className="event-form-fields is-switches" disabled={busy}>
        <label className="event-check"><input type="checkbox" checked={settings.enabled} onChange={e => saveSettings({ enabled: e.target.checked })} />Show the wish wall on invitations</label>
        <label className="event-check"><input type="checkbox" checked={settings.requireApproval} onChange={e => saveSettings({ requireApproval: e.target.checked })} />Only show wishes I approve</label>
      </fieldset>
    </section>
    <div className="event-section-heading"><h2>Messages {wishes && <span>({wishes.length})</span>}</h2><button type="button" onClick={() => setReload(value => value + 1)}><Icon icon="lucide:refresh-cw" aria-hidden="true" />Refresh</button></div>
    {!wishes && !error && <p role="status">Loading wishes…</p>}
    {wishes?.length === 0 && <section className="event-panel empty-state"><Icon icon="lucide:heart-handshake" aria-hidden="true" /><p className="event-muted">No messages yet. They appear here when guests include one with their RSVP.</p></section>}
    {wishes?.length > 0 && <ul className="event-guest-list">{wishes.map(wish => <li className="event-panel guest-row" key={wish.id}><span className="avatar" aria-hidden="true">{initials(wish.guestName)}</span>
      <div className="guest-copy"><h3>{wish.guestName}</h3><p className="event-wish-message">“{wish.message}”</p><p className="event-muted">{wish.attending === 'Yes' ? 'Attending' : 'Not attending'}</p></div>
      <span className={`chip ${visible(wish) ? 'is-success' : wish.status === 'hidden' ? 'is-quiet' : 'is-accent'}`}><span className="chip-dot" aria-hidden="true" />{visible(wish) ? 'On the wall' : wish.status === 'hidden' ? 'Hidden' : 'Needs approval'}</span>
      <div className="event-guest-actions">{wish.status !== 'approved' && <button type="button" disabled={busy} onClick={() => moderate(wish, 'approved')}>Approve</button>}{wish.status !== 'hidden' && <button type="button" disabled={busy} onClick={() => moderate(wish, 'hidden')}>Hide</button>}</div></li>)}</ul>}
  </>
}
