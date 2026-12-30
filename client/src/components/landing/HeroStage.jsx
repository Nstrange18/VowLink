import { useEffect, useRef } from 'react'
import { designImage } from './landingContent'

// The hero picture: the gold heart with real invitation designs floating around it.
// Lightweight progressive enhancement: plain images and CSS. Without JavaScript, with
// reduced motion or on touch screens it is a still composition. With a mouse, the heart
// and cards lean towards the pointer and a highlight follows it. Nothing runs while the
// hero is off screen or the tab is hidden.
const CARDS = [
  ['modern-romance', 'Wedding', 'is-a'],
  ['golden-hour', 'Birthday', 'is-b'],
  ['keynote', 'Conference', 'is-c'],
  ['cap-toss', 'Graduation', 'is-d'],
]

export default function HeroStage() {
  const stage = useRef(null)
  useEffect(() => {
    const element = stage.current
    if (!element || typeof window.matchMedia !== 'function') return undefined
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    const mouse = window.matchMedia('(hover: hover) and (pointer: fine)')
    let frame = 0, visible = true, target = { x: 0, y: 0 }, current = { x: 0, y: 0 }
    const paint = () => {
      frame = 0
      current = { x: current.x + (target.x - current.x) * 0.12, y: current.y + (target.y - current.y) * 0.12 }
      element.style.setProperty('--px', current.x.toFixed(3))
      element.style.setProperty('--py', current.y.toFixed(3))
      if (Math.abs(target.x - current.x) > 0.002 || Math.abs(target.y - current.y) > 0.002) frame = requestAnimationFrame(paint)
    }
    const move = event => {
      if (still.matches || !mouse.matches || !visible) return
      const box = element.getBoundingClientRect()
      target = { x: Math.max(-1, Math.min(1, ((event.clientX - box.left) / box.width) * 2 - 1)), y: Math.max(-1, Math.min(1, ((event.clientY - box.top) / box.height) * 2 - 1)) }
      if (!frame) frame = requestAnimationFrame(paint)
    }
    const leave = () => { target = { x: 0, y: 0 }; if (!frame) frame = requestAnimationFrame(paint) }
    // Floating stops when nobody can see it.
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      element.classList.toggle('is-paused', !visible)
    }) : null
    observer?.observe(element)
    window.addEventListener('pointermove', move, { passive: true })
    document.documentElement.addEventListener('pointerleave', leave)
    element.classList.add('is-live')
    return () => {
      cancelAnimationFrame(frame); observer?.disconnect()
      window.removeEventListener('pointermove', move)
      document.documentElement.removeEventListener('pointerleave', leave)
    }
  }, [])
  return <div ref={stage} className="vl-stage" aria-hidden="true">
    <div className="vl-stage-glow" />
    <div className="vl-stage-ring" />
    {CARDS.map(([id, label, place]) => <figure key={id} className={`vl-stage-card ${place}`}>
      <img src={designImage(id)} alt="" width="540" height="756" decoding="async" fetchPriority={place === 'is-a' ? 'high' : 'auto'} />
      <figcaption>{label}</figcaption>
    </figure>)}
    <div className="vl-stage-heart">
      <img src="/vowlink-mark.webp" alt="" width="512" height="512" fetchPriority="high" />
      <span className="vl-stage-shine" />
    </div>
  </div>
}
