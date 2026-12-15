import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { useConfirm } from '../../components/ui/alert-dialog'
import { useEventScope } from './eventScope'
import { DialogAlert, LoadFailed, Sheet } from './EventUi'
import { LIFECYCLE_CHIPS, longDate } from './eventLifecycle'
import useErrorToast from '../../utils/useErrorToast'

// Event lifecycle, data and retention for the organizer (Milestone 6).
const STATE_COPY = {
  draft: ['Draft', 'Not published yet. Guests cannot open links.'],
  published: ['Published', 'Guest links are live and replies are open.'],
  postponed: ['Postponed', 'Guests see a postponement notice and can still reply.'],
  completed: ['Completed', 'The event has taken place. Replies are closed; you can still read everything.'],
  cancelled: ['Cancelled', 'Guests see a cancellation notice. Replies, entry, payments and WhatsApp sends are off.'],
  archived: ['Archived', 'Guest links are closed and the event is read-only. You can restore it or download your data.'],
}
const today = () => new Date().toISOString().slice(0, 10)
const apiError = (err, fallback) => err.response?.data?.message || fallback

export default function EventLifecyclePanel({ id, onChanged }) {
  const isCurrent = useEventScope()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [sheet, setSheet] = useState(null)
  const [form, setForm] = useState({})
  const [sheetError, setSheetError] = useState('')
  const [confirm, confirmElement] = useConfirm()
  useErrorToast(!data ? error : '', { title: 'Could not load event status' })
  const load = useCallback(() => {
    api.get(`/events/${id}/lifecycle`).then(r => { if (isCurrent()) { setData(r.data); setError('') } }).catch(err => { if (isCurrent()) setError(apiError(err, 'Could not load event status.')) })
  }, [id, isCurrent])
  useEffect(() => { load() }, [load])

  async function run(key, request, success) {
    setBusy(key); setSheetError('')
    try {
      const response = await request()
      if (!isCurrent()) return response
      if (response.data?.lifecycle) setData(current => ({ ...current, lifecycle: response.data.lifecycle, revision: response.data.revision ?? current.revision }))
      if (success) toast.success(success)
      setSheet(null); onChanged?.(); load()
      return response
    } catch (err) {
      const message = apiError(err, 'Please try again.')
      if (sheet) setSheetError(message); else toast.error('Not saved', { description: message })
      return null
    } finally { setBusy('') }
  }
  const open = (kind, initial = {}) => { setSheetError(''); setForm(initial); setSheet(kind) }
  async function cancelEvent() {
    if (!await confirm({ title: 'Cancel this event?', description: 'Guests will see a cancellation notice on their invitation. Replies, event-day entry, payments and WhatsApp sends switch off. Your guest list and payments are kept.', confirmLabel: 'Cancel event', cancelLabel: 'Keep event', tone: 'danger', icon: 'lucide:calendar-x' })) return
    run('cancel', () => api.put(`/events/${id}/lifecycle/status`, { revision: data.revision, status: 'cancelled', note: '' }), 'Event cancelled')
  }
  async function archive() {
    if (!await confirm({ title: 'Archive this event now?', description: 'Guest links close and the event becomes read-only. You can restore it later, and nothing is deleted.', confirmLabel: 'Archive event', icon: 'lucide:archive' })) return
    run('archive', () => api.post(`/events/${id}/lifecycle/archive`), 'Event archived')
  }
  async function restore() {
    if (!await confirm({ title: 'Restore this event?', description: 'You can edit it again. Guest links reopen if the event is still published. It will not be archived again automatically for 30 days.', confirmLabel: 'Restore event', icon: 'lucide:archive-restore' })) return
    run('restore', () => api.post(`/events/${id}/lifecycle/restore`), 'Event restored')
  }
  async function withdraw() {
    if (!await confirm({ title: 'Withdraw your deletion request?', description: 'Your data will follow the normal retention dates instead.', confirmLabel: 'Withdraw request', icon: 'lucide:undo-2' })) return
    run('withdraw', () => api.delete(`/events/${id}/lifecycle/deletion-request`), 'Deletion request withdrawn')
  }
  async function download() {
    setBusy('export')
    try {
      const response = await api.get(`/events/${id}/lifecycle/export`)
      const blob = new Blob([JSON.stringify(response.data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = Object.assign(document.createElement('a'), { href: url, download: `vowlink-event-${id}.json` })
      document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url)
      toast.success('Download ready', { description: 'Event details, guests, replies and payment receipts.' })
    } catch (err) { toast.error('Download failed', { description: apiError(err, 'Please try again.') }) }
    finally { setBusy('') }
  }
  async function submitSheet(event) {
    event.preventDefault()
    if (sheet === 'postpone') {
      const tba = Boolean(form.tba)
      if (!tba && !form.date) { setSheetError('Choose the new date, or switch on “new date to be announced”.'); return }
      await run('postpone', () => api.put(`/events/${id}/lifecycle/status`, { revision: data.revision, status: 'postponed', dateToBeAnnounced: tba, ...(tba ? {} : { eventDate: form.date }), note: form.note || '' }), tba ? 'Event postponed' : 'New date saved')
    } else if (sheet === 'reschedule') {
      if (!form.date) { setSheetError('Choose the new date.'); return }
      await run('reschedule', () => api.put(`/events/${id}/lifecycle/status`, { revision: data.revision, status: 'active', eventDate: form.date, note: form.note || '' }), 'Event is back on')
    } else if (sheet === 'deletion') {
      await run('deletion', () => api.post(`/events/${id}/lifecycle/deletion-request`, { note: form.note || '' }), 'Deletion requested')
    } else if (sheet === 'repeat') {
      if (!form.date) { setSheetError('Choose the date of the next occurrence.'); return }
      const response = await run('repeat', () => api.post(`/events/${id}/lifecycle/repeat`, { eventDate: form.date }), 'Next occurrence created')
      if (response?.data?.event?.id) navigate(`/events/${response.data.event.id}/setup`)
    }
  }

  if (!data) return error ? <LoadFailed title="Event status did not load" retry={load} /> : <div className="event-panel event-skeleton" role="status" aria-label="Loading event status"><span /><span /></div>
  const l = data.lifecycle
  const [stateLabel, stateCopy] = STATE_COPY[l.state] || STATE_COPY.draft
  const chip = LIFECYCLE_CHIPS[l.state]
  const archived = l.state === 'archived'
  const over = ['completed', 'cancelled'].includes(l.state)
  const canSchedule = !archived && l.state !== 'cancelled' && l.state !== 'completed'
  return <div className="lifecycle-page">
    {confirmElement}
    <section className="command-card surface lifecycle-status" aria-labelledby="lifecycle-state">
      <header><h3 id="lifecycle-state">Event status</h3><span className={`chip ${chip?.[1] || (l.state === 'published' ? 'is-success' : 'is-quiet')}`}>{chip ? <Icon icon={chip[2]} aria-hidden="true" /> : <span className="chip-dot" aria-hidden="true" />}{stateLabel}</span></header>
      <p className="lifecycle-lead">{stateCopy}</p>
      {l.statusNote && <p className="event-muted">Note: {l.statusNote}</p>}
      {l.previousDate && l.state !== 'cancelled' && <p className="event-muted">First planned for {longDate(`${l.previousDate}T12:00:00Z`)}.</p>}
      {l.occurrenceOf && <p className="event-muted"><Icon icon="lucide:repeat" aria-hidden="true" /> Part of a repeating series.</p>}
      <div className="lifecycle-actions">
        {canSchedule && <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => open('postpone', { tba: false })}><Icon icon="lucide:calendar-clock" aria-hidden="true" />{l.state === 'postponed' ? 'Change new date' : 'Postpone'}</button>}
        {l.state === 'postponed' && <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => open('reschedule')}><Icon icon="lucide:calendar-check" aria-hidden="true" />Back on, with a date</button>}
        {canSchedule && <button type="button" className="btn is-danger-outline" disabled={Boolean(busy)} onClick={cancelEvent}><Icon icon="lucide:calendar-x" aria-hidden="true" />Cancel event</button>}
        {over && <button type="button" className="btn" disabled={Boolean(busy)} onClick={archive}><Icon icon="lucide:archive" aria-hidden="true" />Archive now</button>}
        {archived && !l.guestDataClearedAt && <button type="button" className="btn is-primary" disabled={Boolean(busy)} onClick={restore}><Icon icon="lucide:archive-restore" aria-hidden="true" />Restore event</button>}
        <button type="button" className="btn is-ghost" disabled={Boolean(busy)} onClick={() => open('repeat')}><Icon icon="lucide:repeat" aria-hidden="true" />Repeat this event</button>
      </div>
    </section>

    <section className="command-card surface" aria-labelledby="lifecycle-retention">
      <header><h3 id="lifecycle-retention">What happens to your data</h3></header>
      {l.endedAt ? <ol className="lifecycle-timeline">
        <TimelineStep done icon="lucide:flag" title={l.state === 'cancelled' ? 'Cancelled' : 'Event ends'} date={l.endedAt} />
        <TimelineStep done={Boolean(l.archivedAt)} icon="lucide:archive" title={l.archivedAt ? 'Archived' : 'Archived automatically'} date={l.archivedAt || l.archiveAt} note="Guest links close. Reversible." />
        <TimelineStep done={Boolean(l.guestDataClearedAt)} icon="lucide:user-x" title="Guest details removed" date={l.guestDataClearedAt || l.guestDataAt} note="Names, phone numbers and emails. Counts and replies stay." />
        <TimelineStep done={Boolean(l.mediaClearedAt)} icon="lucide:image-off" title="Event photos removed" date={l.mediaClearedAt || l.mediaAt} note={data.data.photos ? `${data.data.photos} photo${data.data.photos === 1 ? '' : 's'} now` : 'No photos stored'} />
      </ol> : <p className="event-muted">{l.state === 'postponed' ? 'Nothing is scheduled while the new date is to be announced.' : 'Dates appear here once the event has a date.'}</p>}
      <p className="lifecycle-foot"><Icon icon="lucide:bell" aria-hidden="true" />We remind you before each step. Payment receipts are always kept. {l.policy.deletionEnabled ? '' : 'Removal is not switched on yet; dates are shown so you can plan.'}</p>
    </section>

    <section className="command-card surface" aria-labelledby="lifecycle-data">
      <header><h3 id="lifecycle-data">Your data</h3></header>
      <dl className="stat-list lifecycle-stats">
        <div><dt>Guests</dt><dd>{data.data.guests}</dd></div>
        <div><dt>Replies</dt><dd>{data.data.responses}</dd></div>
        <div><dt>Photos</dt><dd>{data.data.photos}</dd></div>
      </dl>
      <div className="lifecycle-actions">
        <button type="button" className="btn" disabled={Boolean(busy)} onClick={download}><Icon icon="lucide:download" aria-hidden="true" />{busy === 'export' ? 'Preparing…' : 'Download all event data'}</button>
        {l.deletionRequestedAt
          ? <button type="button" className="btn is-ghost" disabled={Boolean(busy)} onClick={withdraw}><Icon icon="lucide:undo-2" aria-hidden="true" />Withdraw deletion request</button>
          : <button type="button" className="btn is-danger-outline" disabled={Boolean(busy)} onClick={() => open('deletion')}><Icon icon="lucide:trash-2" aria-hidden="true" />Ask for early deletion</button>}
      </div>
      {l.deletionRequestedAt && <p className="lifecycle-foot"><Icon icon="lucide:clock" aria-hidden="true" />Deletion requested on {longDate(l.deletionRequestedAt)}. The VowLink team will confirm before anything is removed.</p>}
    </section>

    {sheet && <Sheet title={{ postpone: 'Postpone this event', reschedule: 'Set the new date', deletion: 'Ask for early deletion', repeat: 'Repeat this event' }[sheet]} onClose={() => { if (!busy) setSheet(null) }}>
      <form className="event-form lifecycle-form" onSubmit={submitSheet}>
        <DialogAlert title="Not saved">{sheetError}</DialogAlert>
        {sheet === 'postpone' && <>
          <label className="publish-row is-switch"><span><strong>New date to be announced</strong><small>Guests see that the event is postponed. You can add the date later.</small></span>
            <input type="checkbox" role="switch" checked={Boolean(form.tba)} onChange={e => setForm({ ...form, tba: e.target.checked })} /></label>
          {!form.tba && <label>New date<input type="date" min={today()} value={form.date || ''} onChange={e => setForm({ ...form, date: e.target.value })} data-autofocus /></label>}
          <label>Note for your records <span>Optional</span><input maxLength={500} value={form.note || ''} onChange={e => setForm({ ...form, note: e.target.value })} /></label>
          <p className="event-muted">Replies stay open. Guests who already replied keep their answer and can change it.</p>
        </>}
        {sheet === 'reschedule' && <label>New date<input type="date" min={today()} value={form.date || ''} onChange={e => setForm({ ...form, date: e.target.value })} data-autofocus /></label>}
        {sheet === 'deletion' && <>
          <p className="event-muted">We will remove guest names, contact details and photos for this event earlier than the normal dates. Payment receipts are kept because the law requires it. Download your data first if you want a copy.</p>
          <label>Anything we should know? <span>Optional</span><textarea rows={3} maxLength={500} value={form.note || ''} onChange={e => setForm({ ...form, note: e.target.value })} /></label>
        </>}
        {sheet === 'repeat' && <>
          <p className="event-muted">We copy the details, design, schedule and FAQ into a new draft. Guests, replies, photos and the plan are not copied: each occurrence has its own guest list and plan.</p>
          <label>Date of the next occurrence<input type="date" min={today()} value={form.date || ''} onChange={e => setForm({ ...form, date: e.target.value })} data-autofocus /></label>
        </>}
        <div className="sheet-actions">
          <button type="button" className="btn is-ghost" disabled={Boolean(busy)} onClick={() => setSheet(null)}>Close</button>
          <button type="submit" className={`btn ${sheet === 'deletion' ? 'is-danger-outline' : 'is-primary'}`} disabled={Boolean(busy)}>{busy ? 'Saving…' : { postpone: 'Save', reschedule: 'Save new date', deletion: 'Send request', repeat: 'Create draft' }[sheet]}</button>
        </div>
      </form>
    </Sheet>}
  </div>
}
function TimelineStep({ done, icon, title, date, note }) {
  return <li className={done ? 'is-done' : ''}><span className="lifecycle-dot" aria-hidden="true"><Icon icon={done ? 'lucide:check' : icon} /></span>
    <div><strong>{title}</strong><time>{longDate(date)}</time>{note && <small>{note}</small>}</div></li>
}
