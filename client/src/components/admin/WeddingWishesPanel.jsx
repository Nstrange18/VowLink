import { useCallback, useEffect, useState } from 'react'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { useConfirm } from '../ui/alert-dialog'

// Wedding wishes moderation (December 2026): the messages guests leave with their RSVP and
// show on the wish wall. Approve, hide, remove or restore each one, and optionally approve
// wishes before they show. Removing keeps the guest's RSVP and message; only the wall changes.
const FILTERS = [['all', 'All'], ['review', 'Needs review'], ['shown', 'On the wall'], ['hidden', 'Hidden'], ['removed', 'Removed']]
const matches = (wish, filter) => filter === 'all' ? wish.status !== 'removed'
  : filter === 'review' ? wish.status === 'pending'
    : filter === 'shown' ? wish.shown
      : wish.status === filter

export default function WeddingWishesPanel() {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState('')
  const [filter, setFilter] = useState('all')
  const [busy, setBusy] = useState('')
  const [confirm, confirmElement] = useConfirm()
  const load = useCallback(async () => {
    try { setData((await api.get('/invitations/wishes')).data); setFailed('') }
    catch (err) { setFailed(err.response?.data?.message || 'Could not load wishes.') }
  }, [])
  useEffect(() => { load() }, [load])
  async function setApproval(requireApproval) {
    setBusy('settings')
    try {
      await api.put('/invitations/wishes/settings', { requireApproval })
      toast.success(requireApproval ? 'New wishes now wait for your approval' : 'New wishes now show straight away', { description: 'Wishes already on the wall stay there.' })
      await load()
    } catch (err) { toast.error('Setting not saved', { description: err.response?.data?.message || 'Please try again.' }) }
    finally { setBusy('') }
  }
  async function moderate(wish, status) {
    if (status === 'removed' && !(await confirm({ title: `Remove ${wish.guestName}'s wish?`, description: 'It comes off the wish wall and out of this list. Their RSVP and message are kept, and you can restore it from Removed.', confirmLabel: 'Remove wish', tone: 'danger', icon: 'lucide:message-square-x' }))) return
    setBusy(wish.id)
    try {
      await api.patch(`/invitations/wishes/${wish.id}`, { status })
      toast.success({ approved: 'Wish approved', hidden: 'Wish hidden', removed: 'Wish removed', pending: 'Wish restored' }[status])
    } catch (err) { toast.error('Wish not updated', { description: err.response?.data?.message || 'Please try again.' }) }
    finally { setBusy(''); load() }
  }
  if (failed) return <section className="mt-10 rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-sm text-white/70" aria-labelledby="wishes-title">
    <h3 id="wishes-title" className="font-serif text-2xl text-white mb-2">Wishes</h3>
    <p>{failed}</p><button type="button" onClick={load} className="mt-3 rounded-full border border-[#D8B76A]/40 px-4 py-2 text-xs font-semibold text-[#D8B76A]">Try again</button>
  </section>
  const wishes = data?.wishes || []
  const visible = wishes.filter(wish => matches(wish, filter))
  const count = key => wishes.filter(wish => matches(wish, key)).length
  const chip = wish => wish.status === 'removed' ? ['Removed', 'border-white/15 text-white/50']
    : wish.shown ? ['On the wall', 'border-emerald-400/40 text-emerald-300']
      : wish.status === 'hidden' ? ['Hidden', 'border-white/20 text-white/60']
        : wish.status === 'pending' ? ['Needs review', 'border-[#D8B76A]/50 text-[#D8B76A]']
          : ['Not attending', 'border-white/15 text-white/50']
  return <section className="mt-10" aria-labelledby="wishes-title" data-testid="wedding-wishes">
    {confirmElement}
    <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-xs uppercase tracking-[0.3em] text-[#D8B76A] mb-1">Wish wall</p>
        <h3 id="wishes-title" className="font-serif text-2xl sm:text-3xl text-white">Wishes</h3>
        <p className="mt-1 max-w-xl text-sm text-white/50">Messages guests leave with their RSVP. Only attending guests' wishes appear on your invitation.</p>
      </div>
      <label className="flex max-w-sm cursor-pointer items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
        <span className="text-sm"><strong className="block text-white">Approve wishes before they show</strong><span className="text-xs text-white/50">Applies to new and edited wishes. Ones already on the wall stay.</span></span>
        <input type="checkbox" role="switch" className="h-5 w-9 shrink-0 accent-[#D8B76A]" checked={Boolean(data?.requireApproval)} disabled={!data || busy === 'settings'} onChange={e => setApproval(e.target.checked)} aria-label="Approve wishes before they show" />
      </label>
    </div>
    <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Filter wishes">
      {FILTERS.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={filter === key} onClick={() => setFilter(key)}
        className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${filter === key ? 'border-[#D8B76A] bg-[#D8B76A] text-[#070A13]' : 'border-white/10 text-white/60 hover:border-[#D8B76A]/50'}`}>{label} <span className="opacity-70">{count(key)}</span></button>)}
    </div>
    {!data && <p role="status" className="text-sm text-white/50">Loading wishes…</p>}
    {data && visible.length === 0 && <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center text-sm text-white/50"><Icon icon="lucide:heart-handshake" className="mx-auto mb-2 h-6 w-6 text-[#D8B76A]" aria-hidden="true" />{wishes.length ? 'No wishes here.' : 'No wishes yet. They appear here when guests add a message to their RSVP.'}</div>}
    <ul className="grid gap-3 md:grid-cols-2">
      {visible.map(wish => { const [label, tone] = chip(wish); return <li key={wish.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><p className="font-semibold text-white">{wish.guestName}</p>{wish.invitedAs && wish.invitedAs !== wish.guestName && <p className="text-xs text-white/40">Invited as {wish.invitedAs}</p>}</div>
          <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${tone}`}>{label}</span>
        </div>
        <p className="mt-3 whitespace-pre-line break-words text-sm italic text-white/70">“{wish.message}”</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {wish.status === 'removed'
            ? <button type="button" disabled={busy === wish.id} onClick={() => moderate(wish, 'pending')} className="rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-white/80"><Icon icon="lucide:undo-2" className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />Restore</button>
            : <>
              {!wish.shown && wish.attending === 'Yes' && <button type="button" disabled={busy === wish.id} onClick={() => moderate(wish, 'approved')} className="rounded-full bg-[#D8B76A] px-3 py-1.5 text-xs font-semibold text-[#070A13]"><Icon icon="lucide:check" className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />{wish.status === 'hidden' ? 'Show' : 'Approve'}</button>}
              {wish.status !== 'hidden' && <button type="button" disabled={busy === wish.id} onClick={() => moderate(wish, 'hidden')} className="rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-white/80"><Icon icon="lucide:eye-off" className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />Hide</button>}
              <button type="button" disabled={busy === wish.id} onClick={() => moderate(wish, 'removed')} className="rounded-full border border-red-400/30 px-3 py-1.5 text-xs font-semibold text-red-300"><Icon icon="lucide:trash-2" className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />Remove</button>
            </>}
        </div>
      </li> })}
    </ul>
  </section>
}
