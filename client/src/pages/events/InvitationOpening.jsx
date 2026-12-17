import { useEffect, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import { typeLabel } from './eventCatalog'
import { eventNames, formatEventDate, placeLabel } from './eventFormat'
import InvitationEnvelope, { EnvelopeSurface, envelopeTone } from './InvitationEnvelope'
import { openingOf } from './invitationOpenings'
import './invitationOpening.css'

// One overlay for every opening style. The invitation is already loaded and
// rendered behind it, so skipping is instant and nothing waits on an animation.
// Times in ms: how long the opening plays once started, then how long it clears.
const PLAY = { classic: 2150, modern: 1800, digital: 2300 }
const LEAVE = 750

function Title({ text }) {
  let index = 0
  return <h2 className="digital-title"><span className="sr-only">{text}</span>{text.split(/\s+/).map((word, w) => <span className="digital-word" key={`${word}-${w}`} aria-hidden="true">
    {[...word].map((char, c) => <i key={c} style={{ '--i': Math.min(index++, 34) }}>{char}</i>)}</span>)}</h2>
}

export default function InvitationOpening({ event, settings, guest, onReveal, onDone }) {
  const kind = openingOf(settings)
  const [stage, setStage] = useState(kind === 'digital' ? 'opening' : 'closed')
  const start = useRef(null)
  const callbacks = useRef({})
  useEffect(() => { callbacks.current = { onReveal, onDone } })
  useEffect(() => { start.current?.focus({ preventScroll: true, focusVisible: false }) }, [])
  useEffect(() => {
    if (stage === 'closed') return undefined
    if (stage === 'leaving') {
      callbacks.current.onReveal?.()
      const timer = setTimeout(() => callbacks.current.onDone?.(), LEAVE)
      return () => clearTimeout(timer)
    }
    const timer = setTimeout(() => setStage('leaving'), PLAY[kind])
    return () => clearTimeout(timer)
  }, [stage, kind])
  const skip = () => setStage('leaving')
  const title = event.type === 'wedding' || event.type === 'birthday' ? eventNames(event).join(' & ') : event.shared.title
  return <div className={`opening is-${kind} is-${stage} paper-${envelopeTone(event.type)}`} role="dialog" aria-modal="true" aria-label="Your invitation"
    style={{ '--invitation-accent': settings.accent }} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); skip() } }}>
    {kind === 'digital' ? <>
      <span className="digital-panel is-top" aria-hidden="true" /><span className="digital-panel is-bottom" aria-hidden="true" />
      <div className="digital-content">
        <p className="digital-kicker"><span aria-hidden="true" />{typeLabel(event)} · Invitation for {guest.guestName}</p>
        <Title text={title} />
        <span className="digital-scan" aria-hidden="true" />
        <p className="digital-facts">{event.shared.eventDate && <span>{formatEventDate(event.shared.eventDate)}</span>}<span>{placeLabel(event.shared)}</span></p>
      </div>
    </> : <>
      <EnvelopeSurface type={event.type} />
      <p className="opening-kicker"><img src="/vowlink-mark.webp" alt="" />You’re invited</p>
      <div className="env-stage"><InvitationEnvelope kind={kind} event={event} guest={guest} title={title} />
        <button ref={start} type="button" className="env-hit" disabled={stage !== 'closed'} onClick={() => setStage('opening')} aria-label={`Open your invitation to ${title}`} /></div>
      <p className="opening-hint" aria-hidden="true">{stage === 'closed' ? kind === 'classic' ? 'Tap the seal to open' : 'Tap to open' : ' '}</p>
    </>}
    <button ref={kind === 'digital' ? start : undefined} type="button" className="opening-skip" onClick={skip}>Skip to invitation<Icon icon="lucide:arrow-right" aria-hidden="true" /></button>
  </div>
}
