import { useEffect, useRef, useState } from 'react'
import { DialogAlert } from './EventUi'

export default function UnsavedSetupDialog({ blocker, busy, dirty, error, save, isCurrent, completed = false }) {
  const dialog = useRef(null)
  const stayButton = useRef(null)
  const attempt = useRef(0)
  const [leaving, setLeaving] = useState(false)
  const blocked = blocker.state === 'blocked'
  useEffect(() => {
    if (!blocked) return
    const element = dialog.current
    setLeaving(false)
    element.showModal()
    stayButton.current.focus()
    return () => { attempt.current += 1; element.close() }
  }, [blocked, blocker.location?.key])
  function stay() {
    attempt.current += 1
    setLeaving(false)
    blocker.reset()
  }
  async function saveAndLeave() {
    const sequence = ++attempt.current
    setLeaving(true)
    const success = !busy && !dirty && !error ? true : await save(false)
    if (!isCurrent() || sequence !== attempt.current) return
    setLeaving(false)
    if (success) blocker.proceed()
    else blocker.reset()
  }
  return <dialog ref={dialog} className="event-leave-dialog" aria-labelledby="leave-title" aria-describedby="leave-description" onCancel={cancel => { cancel.preventDefault(); stay() }}>
    <h2 id="leave-title">Leave this setup?</h2>
    <p id="leave-description">{busy ? 'A save is in progress. You can stay, or leave after it succeeds.' : error ? 'The save did not finish. Your entered details are still here.' : !dirty ? 'Your changes are saved. You can leave or stay here.' : 'Your changes have not been saved. Choose what to do before leaving.'}</p>
    {blocked && <DialogAlert title="Save did not finish">{error}</DialogAlert>}
    <div className="event-leave-actions">
      <button ref={stayButton} type="button" onClick={stay}>Stay</button>
      <button type="button" disabled={busy || leaving} onClick={() => { attempt.current += 1; blocker.proceed() }}>Discard changes</button>
      <button type="button" className="event-primary" disabled={leaving} onClick={saveAndLeave}>{completed ? 'Save changes and leave' : 'Save draft and leave'}</button>
    </div>
    {leaving && <p role="status">Saving before leaving…</p>}
  </dialog>
}
