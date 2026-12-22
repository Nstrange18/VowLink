import { useEffect, useRef, useState } from 'react'
import { persona } from './eventCatalog'
import EventArt from './EventArt'
import { templateOf } from './invitationTemplates'
import './invitationExperience.css'

// The page behind an invitation. Each template has its own setting, so choosing
// one changes the whole first impression and not only the card. Decoration only:
// a handful of spans and one SVG, moved with transform and opacity.
const spread = (count, seed) => Array.from({ length: count }, (_, i) => {
  const r = n => { const x = Math.sin((i + 1) * 12.9898 * n + seed) * 43758.5453; return x - Math.floor(x) }
  return { '--x': `${Math.round(r(1) * 100)}%`, '--y': `${Math.round(r(2) * 100)}%`, '--s': (0.6 + r(3) * 0.9).toFixed(2), '--t': `${(11 + r(4) * 12).toFixed(1)}s`, '--d': `-${(r(5) * 20).toFixed(1)}s`, '--r': `${Math.round(r(6) * 360)}deg` }
})
const PIECES = { floral: spread(9, 3), atelier: spread(16, 7), confetti: spread(20, 11), sanctuary: spread(8, 5), laurel: spread(8, 9), 'modern-romance': spread(9, 4), 'royal-heritage': spread(14, 6) }

// `photo` is the organizer's picture when they chose to show it behind the page (the original VowLink look).
export default function InvitationScene({ event, template = 'minimalist', photo = '' }) {
  const [broken, setBroken] = useState('')
  const backdrop = photo && broken !== photo ? photo : ''
  const root = useRef(null)
  // Rest the animation while the hero is scrolled away.
  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === 'undefined') return undefined
    const observer = new IntersectionObserver(([entry]) => entry.target.classList.toggle('is-resting', !entry.isIntersecting))
    observer.observe(root.current)
    return () => observer.disconnect()
  }, [])
  const florals = persona(event.type) === 'wedding' && ['floral', 'minimalist'].includes(template)
  return <div ref={root} className={`invite-scene is-${template}${backdrop ? ' has-photo' : ''}${florals ? ' has-florals' : ''}`} aria-hidden="true">
    {florals && <EventArt event={event} />}
    {templateOf(template).original?.background && <span className="scene-original" style={{ backgroundImage: `url("${templateOf(template).original.background}")` }} />}
    {backdrop && <><img className="scene-photo" src={backdrop} alt="" referrerPolicy="no-referrer" decoding="async" data-no-fallback onError={() => setBroken(photo)} /><span className="scene-veil" /></>}
    <span className="scene-light" />
    {template === 'sanctuary' && <><span className="scene-shaft" /><span className="scene-shaft is-second" /></>}
    {PIECES[template]?.map((style, index) => <i key={index} className={`scene-piece is-${index % 4}`} style={style} />)}
  </div>
}
