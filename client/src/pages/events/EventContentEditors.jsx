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
import MemoriesGallery, { GALLERY_LAYOUTS } from '../../components/invitation/MemoriesGallery'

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
// Gallery & Memories: the original wedding's Slideshow of Memories for every event. Uploads,
// replacements and removals apply at once; the heading, layout, visibility, order and
// captions are edited together and saved with the save bar.
const GALLERY_TEXT = { heading: 60, subheading: 120, caption: 140 }
const galleryDraft = gallery => ({ visible: gallery.visible !== false, heading: gallery.heading || '', subheading: gallery.subheading || '', layout: gallery.layout || 'slideshow', photos: gallery.photos.map(({ id, url, caption }) => ({ id, url, caption: caption || '' })) })
const gallerySnapshot = draft => JSON.stringify(draft)
// Keep the organizer's edits when photos are added or removed on the server.
const mergeGallery = (draft, gallery) => {
  const fresh = new Map(gallery.photos.map(photo => [photo.id, photo]))
  const kept = draft.photos.filter(photo => fresh.has(photo.id)).map(photo => ({ ...photo, url: fresh.get(photo.id).url }))
  const added = gallery.photos.filter(photo => !draft.photos.some(item => item.id === photo.id)).map(({ id, url, caption }) => ({ id, url, caption: caption || '' }))
  return { ...draft, photos: [...kept, ...added] }
}
export function GalleryManager({ id }) {
  const { state, setState, error: loadError, retry, isCurrent } = useEventContent(id)
  const [confirm, confirmElement] = useConfirm()
  const [working, setWorking] = useState(false)
  const [actionError, setActionError] = useState('')
  const [draft, setDraft] = useState(null)
  const [saved, setSaved] = useState('')
  useErrorToast(actionError, { title: 'Gallery not updated' })
  const input = useRef(null)
  const replaceInput = useRef(null)
  const replacing = useRef(null)
  const gallery = state?.content.gallery
  // Prefixed so an empty gallery still differs from "not loaded yet" and the draft gets built.
  const photoIds = gallery ? `loaded|${gallery.photos.map(photo => `${photo.id}:${photo.url}`).join('|')}` : ''
  useEffect(() => {
    if (!gallery) return
    setDraft(current => current ? mergeGallery(current, gallery) : galleryDraft(gallery))
    setSaved(current => current ? gallerySnapshot(mergeGallery(JSON.parse(current), gallery)) : gallerySnapshot(galleryDraft(gallery)))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoIds])
  const dirty = draft !== null && gallerySnapshot(draft) !== saved
  const payload = useCallback(() => ({ visible: draft.visible, heading: draft.heading.trim(), subheading: draft.subheading.trim(), layout: draft.layout,
    order: draft.photos.map(photo => photo.id), captions: Object.fromEntries(draft.photos.map(photo => [photo.id, photo.caption.trim()])) }), [draft])
  const onSaved = useCallback(data => { const next = galleryDraft(data.content.gallery); setDraft(next); setSaved(gallerySnapshot(next)) }, [])
  const { busy, error, notice, setNotice, save } = useSaver({ id, path: 'gallery', state, setState, isCurrent, payload, onSaved })
  const blocker = useEventLeaveGuard(dirty, busy || working, isCurrent)
  if (!state) return <LoadState error={loadError} retry={retry} />
  if (!state.content.features.gallery.available) return <FeatureLocked title="Gallery & Memories" plans="Classic (3 photos), Plus (10 photos) and Pro (25 photos)" reason={state.content.features.gallery.reason}>Share a slideshow, grid or masonry of favourite photos, with captions and your own heading, on the invitation.</FeatureLocked>
  if (!draft) return <LoadState error={loadError} retry={retry} />
  const { maxPhotos } = gallery
  const defaultHeading = gallery.defaultHeading || 'Gallery'
  const count = gallery.photos.length
  const valid = file => ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) && file.size <= 12 * 1024 * 1024
  async function upload(files) {
    const chosen = [...files].slice(0, maxPhotos - count)
    if (!chosen.length) return
    setWorking(true); setActionError(''); setNotice('')
    let added = 0
    for (const file of chosen) {
      if (!valid(file)) { setActionError(`${file.name} was skipped. Use JPEG, PNG or WebP images up to 12 MB.`); continue }
      try { const response = await api.post(`/events/${id}/gallery`, { image: await readImage(file) }); if (!isCurrent()) return; setState(response.data); added += 1 }
      catch (err) { if (isCurrent()) setActionError(err.response?.data?.message || `Could not upload ${file.name}.`) }
    }
    if (isCurrent()) { setWorking(false); if (added) toast.success(`${added} photo${added === 1 ? '' : 's'} added to the gallery.`); if (input.current) input.current.value = '' }
  }
  async function replace(file) {
    const photo = replacing.current
    if (replaceInput.current) replaceInput.current.value = ''
    if (!file || !photo) return
    if (!valid(file)) { setActionError('Use a JPEG, PNG or WebP image up to 12 MB.'); return }
    setWorking(true); setActionError('')
    try { const response = await api.put(`/events/${id}/gallery/${photo.id}/image`, { image: await readImage(file) }); if (isCurrent()) { setState(response.data); toast.success('Photo replaced. Its place and caption stay the same.') } }
    catch (err) { if (isCurrent()) setActionError(err.response?.data?.message || 'Could not replace the photo.') }
    finally { if (isCurrent()) setWorking(false) }
  }
  async function remove(photo, index) {
    if (working || busy || !await confirm({ title: `Remove photo ${index + 1} from the gallery?`, description: 'Guests will no longer see it. This cannot be undone.', confirmLabel: 'Remove photo', tone: 'danger' })) return
    setWorking(true); setActionError('')
    try { const response = await api.delete(`/events/${id}/gallery/${photo.id}`); if (isCurrent()) { setState(response.data); toast.success('Photo removed.') } }
    catch (err) { if (isCurrent()) setActionError(err.response?.data?.message || 'Could not remove the photo.') }
    finally { if (isCurrent()) setWorking(false) }
  }
  const edit = changes => { setNotice(''); setDraft(current => ({ ...current, ...changes })) }
  const move = (index, by) => edit({ photos: (list => { const next = [...list]; [next[index], next[index + by]] = [next[index + by], next[index]]; return next })(draft.photos) })
  const caption = (photoId, value) => edit({ photos: draft.photos.map(photo => photo.id === photoId ? { ...photo, caption: value } : photo) })
  const disabled = busy || working
  return <>
    {confirmElement}
    <form id="gallery-form" className="event-panel event-form event-gallery-editor" onSubmit={submit => { submit.preventDefault(); if (submit.currentTarget.reportValidity()) save() }}>
      <div className="event-section-heading"><div><h2>Gallery &amp; Memories</h2><p className="event-muted">{count} / {maxPhotos} photos · JPEG, PNG or WebP up to 12 MB each, optimized automatically. The invitation cover photo is separate and does not count.</p></div>
        <label className={`event-primary event-upload${disabled || count >= maxPhotos ? ' is-disabled' : ''}`}><Icon icon="lucide:image-plus" aria-hidden="true" />{working ? 'Working…' : 'Add photos'}<input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={disabled || count >= maxPhotos} onChange={e => upload(e.target.files)} /></label></div>
      <input ref={replaceInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => replace(e.target.files[0])} />
      <fieldset className="event-form-fields" disabled={disabled}>
        <label className="event-check"><input type="checkbox" role="switch" checked={draft.visible} onChange={e => edit({ visible: e.target.checked })} />Show the gallery on the invitation</label>
        <div className="event-gallery-fields">
          <label>Section heading<input maxLength={GALLERY_TEXT.heading} value={draft.heading} placeholder={defaultHeading} onChange={e => edit({ heading: e.target.value })} /><span>{draft.heading ? `${draft.heading.length} / ${GALLERY_TEXT.heading}` : `Guests see “${defaultHeading}” until you write your own.`}</span></label>
          <label>Line under the heading (optional)<input maxLength={GALLERY_TEXT.subheading} value={draft.subheading} onChange={e => edit({ subheading: e.target.value })} /><span>{draft.subheading.length} / {GALLERY_TEXT.subheading}</span></label>
        </div>
        <div className="design-group"><p className="design-label" id="gallery-layout">Layout</p>
          <div className="event-gallery-layouts" role="radiogroup" aria-labelledby="gallery-layout">{GALLERY_LAYOUTS.map(([key, title, icon]) => <label key={key} className={draft.layout === key ? 'is-selected' : ''}>
            <input type="radio" name="gallery-layout" value={key} checked={draft.layout === key} onChange={() => edit({ layout: key })} /><Icon icon={icon} aria-hidden="true" /><span>{title}</span></label>)}</div></div>
        {count === 0 ? <div className="empty-state"><Icon icon="lucide:images" aria-hidden="true" /><p className="event-muted">No photos yet. The gallery stays hidden on the invitation until you add one.</p></div>
          : <ol className="event-gallery-list">{draft.photos.map((photo, index) => <li key={photo.id}>
            <img src={photo.url} alt={photo.caption || `Gallery photo ${index + 1}`} loading="lazy" />
            <div className="event-gallery-item">
              <label>Caption for photo {index + 1} (optional)<input maxLength={GALLERY_TEXT.caption} value={photo.caption} onChange={e => caption(photo.id, e.target.value)} /></label>
              <div className="event-inline-actions">
                <button type="button" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Move photo ${index + 1} earlier`}><Icon icon="lucide:arrow-up" aria-hidden="true" /></button>
                <button type="button" disabled={index === draft.photos.length - 1} onClick={() => move(index, 1)} aria-label={`Move photo ${index + 1} later`}><Icon icon="lucide:arrow-down" aria-hidden="true" /></button>
                <button type="button" disabled={dirty} title={dirty ? 'Save your changes first' : undefined} onClick={() => { replacing.current = photo; replaceInput.current?.click() }} aria-label={`Replace photo ${index + 1}`}><Icon icon="lucide:replace" aria-hidden="true" />Replace</button>
                <button type="button" disabled={dirty} title={dirty ? 'Save your changes first' : undefined} onClick={() => remove(photo, index)} aria-label={`Remove photo ${index + 1}`}><UiGlyph name="trash" />Remove</button>
              </div>
            </div>
          </li>)}</ol>}
      </fieldset>
    </form>
    {count > 0 && <section className="event-panel event-gallery-preview" aria-label="Guest preview">
      <div className="event-form-heading"><h2>Guest preview</h2><p>{draft.visible ? 'How this section looks on the invitation.' : 'Hidden. Guests will not see this section until you show it again.'}</p></div>
      <div className={`invite-page-v2 event-public${draft.visible ? '' : ' is-muted'}`}><MemoriesGallery className="event-public-section event-memories" photos={draft.photos} heading={draft.heading.trim() || defaultHeading} subheading={draft.subheading.trim()} layout={draft.layout} /></div>
    </section>}
    <SaveBar form="gallery-form" busy={busy} dirty={dirty} notice={notice} error={error} label="Save gallery" />
    <UnsavedSetupDialog blocker={blocker} busy={busy} dirty={dirty} error={error} save={save} isCurrent={isCurrent} completed />
  </>
}

export function WishesManager({ id }) {
  const { state, setState, error: loadError, retry, isCurrent } = useEventContent(id)
  const [wishes, setWishes] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useErrorToast(error, { title: 'Wishes not updated' })
  const [confirm, confirmElement] = useConfirm()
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
    if (status === 'removed' && !(await confirm({ title: `Remove ${wish.guestName}'s wish?`, description: 'It comes off the wish wall and out of this list. Their RSVP and message are kept, and you can restore it from Removed.', confirmLabel: 'Remove wish', tone: 'danger', icon: 'lucide:message-square-x' }))) return
    setBusy(true); setError(''); setNotice('')
    try { await api.patch(`/events/${id}/wishes/${wish.id}`, { status }); if (isCurrent()) { setNotice({ approved: `Wish from ${wish.guestName} is now visible.`, hidden: `Wish from ${wish.guestName} is hidden.`, removed: `Wish from ${wish.guestName} is removed. Restore it from Removed.`, pending: `Wish from ${wish.guestName} is restored.` }[status]); setReload(value => value + 1) } }
    catch (err) { if (isCurrent()) { setError(err.response?.data?.message || 'Could not update the wish.'); setReload(value => value + 1) } }
    finally { if (isCurrent()) setBusy(false) }
  }
  const visible = wish => settings.requireApproval ? wish.status === 'approved' : !['hidden', 'removed'].includes(wish.status)
  const active = wishes?.filter(wish => wish.status !== 'removed'), removed = wishes?.filter(wish => wish.status === 'removed') || []
  return <>
    {confirmElement}
    {notice && <p role="status" className="event-notice">{notice}</p>}
    <section className="event-panel event-form">
      <div className="event-form-heading"><h2>Wish wall</h2><p>Guests leave a message when they RSVP. Wishes are shown under the guest name you entered, never a name typed by the guest.</p></div>
      <fieldset className="event-form-fields is-switches" disabled={busy}>
        <label className="event-check"><input type="checkbox" role="switch" checked={settings.enabled} onChange={e => saveSettings({ enabled: e.target.checked })} />Show the wish wall on invitations</label>
        <label className="event-check"><input type="checkbox" role="switch" checked={settings.requireApproval} onChange={e => saveSettings({ requireApproval: e.target.checked })} />Only show wishes I approve</label>
      </fieldset>
    </section>
    <div className="event-section-heading"><h2>Messages {active && <span>({active.length})</span>}</h2><button type="button" onClick={() => setReload(value => value + 1)}><Icon icon="lucide:refresh-cw" aria-hidden="true" />Refresh</button></div>
    {!wishes && !error && <p role="status">Loading wishes…</p>}
    {active?.length === 0 && <section className="event-panel empty-state"><Icon icon="lucide:heart-handshake" aria-hidden="true" /><p className="event-muted">No messages yet. They appear here when guests include one with their RSVP.</p></section>}
    {active?.length > 0 && <ul className="event-guest-list">{active.map(wish => <li className="event-panel guest-row" key={wish.id}><span className="avatar" aria-hidden="true">{initials(wish.guestName)}</span>
      <div className="guest-copy"><h3>{wish.guestName}</h3><p className="event-wish-message">“{wish.message}”</p><p className="event-muted">{wish.attending === 'Yes' ? 'Attending' : 'Not attending'}</p></div>
      <span className={`chip ${visible(wish) ? 'is-success' : wish.status === 'hidden' ? 'is-quiet' : 'is-accent'}`}><span className="chip-dot" aria-hidden="true" />{visible(wish) ? 'On the wall' : wish.status === 'hidden' ? 'Hidden' : 'Needs approval'}</span>
      <div className="event-guest-actions">{wish.status !== 'approved' && <button type="button" disabled={busy} onClick={() => moderate(wish, 'approved')}>Approve</button>}{wish.status !== 'hidden' && <button type="button" disabled={busy} onClick={() => moderate(wish, 'hidden')}>Hide</button>}<button type="button" disabled={busy} onClick={() => moderate(wish, 'removed')}>Remove</button></div></li>)}</ul>}
    {removed.length > 0 && <details className="event-panel event-wishes-removed"><summary>Removed ({removed.length})</summary>
      <ul className="event-guest-list">{removed.map(wish => <li className="guest-row" key={wish.id}><span className="avatar" aria-hidden="true">{initials(wish.guestName)}</span>
        <div className="guest-copy"><h3>{wish.guestName}</h3><p className="event-wish-message">“{wish.message}”</p></div>
        <div className="event-guest-actions"><button type="button" disabled={busy} onClick={() => moderate(wish, 'pending')}>Restore</button></div></li>)}</ul>
    </details>}
  </>
}
