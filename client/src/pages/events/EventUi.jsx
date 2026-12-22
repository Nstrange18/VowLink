import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import UiGlyph from './UiGlyph'
import useErrorToast from '../../utils/useErrorToast'

// Shared building blocks for the event management screens.

// Always-visible save state. Errors appear here too, so a long form never
// hides them above the fold.
export function SaveBar({ form, busy, dirty, notice, error, label = 'Save changes', disabled = false, region = 'Save changes' }) {
  useErrorToast(error, { title: 'Changes not saved' })
  return <div className={`save-bar${error ? ' is-error' : dirty || busy ? ' is-dirty' : ''}`} role="region" aria-label={region}>
    {error ? <p role="status"><span className="error-dot" aria-hidden="true" />Not saved</p>
      : <p role="status">{busy ? 'Saving…' : dirty ? <><span className="dirty-dot" aria-hidden="true" />Unsaved changes</> : <><span className="clean-dot" aria-hidden="true" />{notice || 'All changes saved'}</>}</p>}
    <button type="submit" form={form} className="btn is-primary" disabled={busy || !dirty || disabled}>{busy ? 'Saving…' : label}</button>
  </div>
}

// Native modal: bottom sheet on phones, centred dialog on larger screens.
export function Sheet({ title, onClose, children, className = "" }) {
  const dialog = useRef(null)
  const titleId = useId()
  useLayoutEffect(() => {
    const element = dialog.current
    element.showModal()
    element.querySelector('[data-autofocus]')?.focus()
    return () => element.close()
  }, [])
  return <dialog ref={dialog} className={`sheet ${className}`.trim()} aria-labelledby={titleId} onCancel={cancel => { cancel.preventDefault(); onClose() }}>
    <header className="sheet-head"><h2 id={titleId}>{title}</h2><button type="button" className="hdr-icon-btn" aria-label="Close" onClick={onClose}><UiGlyph name="close" /></button></header>
    {children}
  </dialog>
}

// Secondary row actions. Closes after a choice, on Escape, or on an outside press.
export function RowMenu({ label, children }) {
  const root = useRef(null)
  const trigger = useRef(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return undefined
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(false) }
    const escape = event => { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [open])
  return <div className="row-menu" ref={root} onBlur={event => { if (event.relatedTarget && !root.current.contains(event.relatedTarget)) setOpen(false) }}>
    <button ref={trigger} type="button" className="hdr-icon-btn" aria-label={label} aria-expanded={open} onClick={() => setOpen(value => !value)}><UiGlyph name="more" /></button>
    {open && <div className="row-menu-panel" onClickCapture={() => trigger.current?.focus()} onClick={() => setOpen(false)}>{children}</div>}
  </div>
}

export const initials = name => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()

// Shown when a whole section could not load, in place of a bare error box.
// The error itself also appears as a popup (see useErrorToast).
export function LoadFailed({ title = 'This section did not load', retry }) {
  return <section className="event-panel empty-state load-failed" role="status">
    <span className="load-failed-mark" aria-hidden="true">!</span>
    <h2>{title}</h2>
    <p className="event-muted">Check your connection, then try again. Nothing you saved has been lost.</p>
    {retry && <button type="button" className="btn" onClick={retry}>Try again</button>}
  </section>
}

// Errors inside an open dialog. Popups sit underneath a modal dialog, so these
// stay in the dialog but use the same look as the popups.
export function DialogAlert({ title = 'Something went wrong', children }) {
  if (!children) return null
  return <div className="dialog-alert" role="alert"><span className="dialog-alert-mark" aria-hidden="true">!</span><div><strong>{title}</strong><p>{children}</p></div></div>
}
