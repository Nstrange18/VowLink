import { useEffect, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import InvitationExperience from './InvitationExperience'
import { openingOf } from './invitationOpenings'

// Full-screen preview of unsaved work, using the guest page itself.
export default function InvitationPreviewDialog({ event, settings, guest, playOpening, onClose }) {
  const dialog = useRef(null)
  const [run, setRun] = useState({ id: 0, play: playOpening })
  useEffect(() => {
    const element = dialog.current, opener = document.activeElement
    element.showModal()
    document.documentElement.classList.add('invite-opening')
    return () => { element.close(); document.documentElement.classList.remove('invite-opening'); opener?.focus?.({ preventScroll: true }) }
  }, [])
  const hasOpening = openingOf(settings) !== 'direct'
  return <dialog ref={dialog} className="invite-preview" aria-label="Guest preview" onCancel={e => { e.preventDefault(); onClose() }}>
    <div className="event-onboarding event-public invite-page-v2"><InvitationExperience key={run.id} preview playOpening={run.play && hasOpening} onRsvp={() => {}}
      data={{ event, settings, guest, response: null, closed: false, lifecycle: null, content: null, entry: null }} /></div>
    <div className="invite-preview-bar"><p><strong>Guest preview</strong><span>RSVP is off here. Agenda, gallery and other sections appear on the live page.</span></p>
      {hasOpening && <button type="button" className="btn" onClick={() => { dialog.current.scrollTo(0, 0); setRun(current => ({ id: current.id + 1, play: true })) }}><Icon icon="lucide:rotate-ccw" aria-hidden="true" />Replay opening</button>}
      <button type="button" className="btn is-primary" onClick={onClose}>Close preview</button></div>
  </dialog>
}
