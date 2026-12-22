import { useLayoutEffect, useRef } from 'react'
import DrawnHeart from './DrawnHeart'
import './welcome.css'

export default function WelcomeDialog({ wedding, onTour, onSkip, onDismiss }) {
  const dialog = useRef(null)
  useLayoutEffect(() => {
    const element = dialog.current, opener = document.activeElement
    element.showModal()
    return () => { element.close(); opener?.focus?.({ preventScroll: true }) }
  }, [])
  return <dialog ref={dialog} className="welcome" aria-labelledby="welcome-title" aria-describedby="welcome-copy"
    onCancel={event => { event.preventDefault(); onDismiss() }}
    // Browsers close without asking first when Escape comes before any click.
    onClose={() => { if (dialog.current && !dialog.current.open) onDismiss() }}>
    <DrawnHeart />
    <h2 id="welcome-title">Welcome to <em>the new VowLink</em></h2>
    <p id="welcome-copy">{wedding ? 'Your wedding, guests and replies are all still here.' : 'Your events, guests and replies are all still here.'} There is a fresh look, and room for every other occasion too.</p>
    <div className="welcome-actions">
      <button type="button" className="welcome-main" autoFocus onClick={onTour}>Show me around</button>
      <button type="button" className="welcome-skip" onClick={onSkip}>{wedding ? 'Go to my wedding' : 'Go to my events'}</button>
    </div>
    <p className="welcome-note">Four quick stops. You can replay them any time.</p>
  </dialog>
}
