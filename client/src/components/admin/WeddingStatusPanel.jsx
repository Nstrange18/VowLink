import { useEffect, useState } from 'react'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { useConfirm } from '../ui/alert-dialog'

// Postpone or cancel the wedding, or bring it back (December 2026). Guests see a notice on
// their invitation. Cancelling closes new replies, gift details, plan and WhatsApp purchases
// and automated sends. Nothing is deleted, and it can always be undone here.
const today = () => new Date().toISOString().slice(0, 10)
const day = value => (value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '')

export default function WeddingStatusPanel() {
  const [status, setStatus] = useState(null)
  const [weddingDate, setWeddingDate] = useState(null)
  const [mode, setMode] = useState('') // '' | postpone | cancel
  const [newDate, setNewDate] = useState('')
  const [tba, setTba] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [confirm, confirmElement] = useConfirm()
  useEffect(() => {
    api.get('/auth/me').then(({ data }) => { const user = data.user || data; setStatus(user.weddingLifecycle || { status: 'active' }); setWeddingDate(user.weddingDate || null) })
      .catch(() => setFailed(true))
  }, [])
  async function save(body, success) {
    setBusy(true)
    try {
      const { data } = await api.put('/auth/wedding-status', body)
      setStatus(data.weddingLifecycle); setWeddingDate(data.user?.weddingDate || weddingDate)
      try { const stored = JSON.parse(localStorage.getItem('user') || '{}'); localStorage.setItem('user', JSON.stringify({ ...stored, weddingDate: data.user?.weddingDate, weddingLifecycle: data.weddingLifecycle })) } catch { /* storage is optional */ }
      setMode(''); setNote(''); setNewDate(''); setTba(false)
      toast.success(success.title, { description: success.description })
    } catch (err) { toast.error('Wedding status not changed', { description: err.response?.data?.message || 'Please try again.' }) }
    finally { setBusy(false) }
  }
  async function submit(e) {
    e.preventDefault()
    if (mode === 'cancel') {
      if (!(await confirm({ title: 'Cancel the wedding?', description: 'Guests see a cancellation notice on their invitation. New replies, gift details, plan and WhatsApp purchases and automated messages are switched off. Nothing is deleted, and you can restore the wedding here at any time.', confirmLabel: 'Cancel the wedding', cancelLabel: 'Keep it', tone: 'danger', icon: 'lucide:calendar-x' }))) return
      save({ status: 'cancelled', note }, { title: 'Wedding cancelled', description: 'Guests now see your notice. You can restore the wedding here.' })
    } else {
      save({ status: 'postponed', note, ...(tba ? { dateToBeAnnounced: true } : { weddingDate: newDate }) }, { title: 'Wedding postponed', description: tba ? 'Guests see that a new date is coming.' : 'Guests see the new date. Replies stay open.' })
    }
  }
  async function restore() {
    if (!(await confirm({ title: 'Bring the wedding back?', description: `The notice is removed and everything switches back on.${weddingDate ? ` The wedding date stays ${day(weddingDate)}; change it in Wedding details if needed.` : ''}`, confirmLabel: 'Restore wedding', icon: 'lucide:calendar-check' }))) return
    save({ status: 'active' }, { title: 'Wedding restored', description: 'Guests no longer see a notice.' })
  }
  if (failed) return null
  const current = status?.status || 'active'
  const tone = current === 'cancelled' ? 'border-red-400/40 text-red-300' : current === 'postponed' ? 'border-[#D8B76A]/50 text-[#D8B76A]' : 'border-emerald-400/40 text-emerald-300'
  return <div className="xl:col-span-2 p-3 sm:p-5 rounded-2xl border border-white/10 bg-[#0D1220] space-y-4" data-testid="wedding-status">
    {confirmElement}
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="text-sm font-semibold uppercase tracking-widest text-[#D8B76A]">Wedding status</h3>
        <p className="mt-1 max-w-2xl text-xs text-white/50">Postpone or cancel the wedding. Guests see a notice on their invitation, and nothing is ever deleted.</p>
      </div>
      {status && <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${tone}`}>{current === 'cancelled' ? 'Cancelled' : current === 'postponed' ? (status.dateToBeAnnounced ? 'Postponed · new date to come' : 'Postponed') : 'On schedule'}</span>}
    </div>
    {status && current !== 'active' && <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-white/70">
      <p className="font-semibold text-white">What guests see</p>
      <p className="mt-1">{status.guest?.notice}</p>
      {status.note && <p className="mt-1 italic">“{status.note}”</p>}
      {current === 'postponed' && !status.dateToBeAnnounced && status.previousDate && <p className="mt-2 text-xs text-white/50">Moved from {day(status.previousDate)} to {day(weddingDate)}.</p>}
      {current === 'cancelled' && <p className="mt-2 text-xs text-white/50">Replies, gift details, purchases and automated messages are switched off. Replies already received are kept.</p>}
    </div>}
    {status && !mode && <div className="flex flex-wrap gap-2">
      {current !== 'cancelled' && <button type="button" onClick={() => { setMode('postpone'); setTba(Boolean(status.dateToBeAnnounced)) }} className="rounded-full border border-[#D8B76A]/40 px-4 py-2 text-xs font-semibold text-[#D8B76A]"><Icon icon="lucide:calendar-clock" className="mr-1.5 inline h-4 w-4" aria-hidden="true" />{current === 'postponed' ? 'Change the new date' : 'Postpone'}</button>}
      {current !== 'cancelled' && <button type="button" onClick={() => setMode('cancel')} className="rounded-full border border-red-400/30 px-4 py-2 text-xs font-semibold text-red-300"><Icon icon="lucide:calendar-x" className="mr-1.5 inline h-4 w-4" aria-hidden="true" />Cancel the wedding</button>}
      {current !== 'active' && <button type="button" onClick={restore} disabled={busy} className="rounded-full bg-[#D8B76A] px-4 py-2 text-xs font-semibold text-[#070A13]"><Icon icon="lucide:calendar-check" className="mr-1.5 inline h-4 w-4" aria-hidden="true" />Restore the wedding</button>}
    </div>}
    {mode && <form onSubmit={submit} className="space-y-3 rounded-xl border border-white/10 p-3">
      {mode === 'postpone' && <>
        <label className="flex items-center gap-2 text-sm text-white/80"><input type="checkbox" role="switch" checked={tba} onChange={e => setTba(e.target.checked)} className="accent-[#D8B76A]" />New date to be announced</label>
        {!tba && <label className="block text-xs text-white/60">New wedding date<input type="date" required min={today()} value={newDate} onChange={e => setNewDate(e.target.value)} className="mt-1 block w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white" /></label>}
      </>}
      <label className="block text-xs text-white/60">Note for guests (optional)<textarea maxLength={500} rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder={mode === 'cancel' ? 'For example: Thank you for your love and understanding.' : 'For example: Same venue, same time.'} className="mt-1 block w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white" /><span className="mt-1 block text-right text-[10px] text-white/40">{note.length} / 500</span></label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={`rounded-full px-4 py-2 text-xs font-semibold ${mode === 'cancel' ? 'bg-red-600 text-white' : 'bg-[#D8B76A] text-[#070A13]'}`}>{busy ? 'Saving…' : mode === 'cancel' ? 'Cancel the wedding' : 'Postpone the wedding'}</button>
        <button type="button" onClick={() => setMode('')} className="rounded-full border border-white/15 px-4 py-2 text-xs font-semibold text-white/70">Back</button>
      </div>
    </form>}
  </div>
}
