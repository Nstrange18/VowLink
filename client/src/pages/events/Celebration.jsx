import { useEffect } from 'react'
import { persona } from './eventCatalog'

// A short burst when a guest says yes. Purely visual, gone in under three
// seconds, and left out entirely for guests who prefer less motion.
const PIECES = Array.from({ length: 34 }, (_, i) => {
  const angle = (i / 34) * Math.PI * 2, reach = 26 + (i * 37) % 22
  return { '--dx': `${(Math.cos(angle) * reach).toFixed(1)}vmin`, '--dy': `${(Math.sin(angle) * reach - 14).toFixed(1)}vmin`, '--spin': `${(i * 97) % 540}deg`, '--d': `${(i % 6) * 22}ms` }
})
export default function Celebration({ type, onDone }) {
  useEffect(() => { const timer = setTimeout(onDone, 2600); return () => clearTimeout(timer) }, [onDone])
  return <div className={`celebration is-${persona(type)}`} aria-hidden="true">{PIECES.map((style, index) => <i key={index} className={`is-${index % 4}`} style={style} />)}</div>
}
