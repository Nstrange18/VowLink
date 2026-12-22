// Decorative artwork for invitation designs. Inline SVG in currentColor, so
// every motif follows the organizer's accent colour in light and dark tones.

import { nearest, painted } from './invitationTemplates'

function Sprig({ className }) {
  const leaves = [[22, 92, -38], [38, 74, -52], [54, 58, -30], [72, 44, -58], [90, 32, -36], [110, 22, -62]]
  return <svg className={className} viewBox="0 0 160 160" aria-hidden="true" focusable="false">
    <path d="M6 112 C 40 84, 80 46, 150 10" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    {leaves.map(([x, y, angle], index) => <g key={index} transform={`translate(${x} ${y}) rotate(${angle})`}>
      <ellipse cx="0" cy="-9" rx="4.6" ry="11" fill="currentColor" opacity={index % 2 ? 0.34 : 0.5} />
      <ellipse cx="0" cy="9" rx="4.2" ry="10" fill="currentColor" opacity={index % 2 ? 0.46 : 0.3} transform="rotate(180)" />
    </g>)}
    <circle cx="150" cy="10" r="3" fill="currentColor" opacity=".55" />
  </svg>
}
function Geometry({ className }) {
  return <svg className={className} viewBox="0 0 160 160" aria-hidden="true" focusable="false" fill="none" stroke="currentColor">
    {[30, 52, 74, 96].map((radius, index) => <circle key={radius} cx="0" cy="0" r={radius} strokeWidth="1" opacity={0.5 - index * 0.09} />)}
    <path d="M0 120 L120 0 M0 150 L150 0" strokeWidth="1" opacity=".28" />
    <rect x="104" y="104" width="14" height="14" transform="rotate(45 111 111)" strokeWidth="1.2" opacity=".5" />
  </svg>
}
// A true round-topped window drawn in CSS, so it never stretches with the card's height.
function Arch() {
  return <div className="motif-arch"><span className="arch-line is-outer" /><span className="arch-line is-inner" /></div>
}
const range = count => Array.from({ length: count }, (_, i) => i)
// Painted roses, held at the top and bottom of the card so they keep their shape at any height.
const PAINTED = {
  light: [['#b5656f', 'Blush Pink Watercolor.webp'], ['#96702e', 'Cream Floral Elegance.webp']],
  dark: [['#4a4a4a', 'Midnight Black Floral2.webp'], ['#17573a', 'Emerald Eucalyptus Frame.webp'], ['#96702e', 'template_plus_3.webp']],
}
function PaintedFlorals({ accent = '#96702e', tone }) {
  const url = `url("${painted(nearest(accent, PAINTED[tone === 'dark' ? 'dark' : 'light']))}")`
  return <div className="card-motif motif-painted" aria-hidden="true"><span style={{ backgroundImage: url }} /><span style={{ backgroundImage: url }} /></div>
}
// Art deco: a fan of gold leaf above, its reflection below, and stepped corners.
function DecoFan({ className }) {
  return <svg className={className} viewBox="0 0 400 132" aria-hidden="true" focusable="false" fill="none" stroke="currentColor">
    {range(25).map(i => { const a = (i / 24) * Math.PI, long = i % 2 ? 96 : 122; return <path key={i} d={`M${(200 - Math.cos(a) * 30).toFixed(1)} ${(Math.sin(a) * 30).toFixed(1)} L${(200 - Math.cos(a) * long).toFixed(1)} ${(Math.sin(a) * long).toFixed(1)}`} strokeWidth={i % 2 ? 0.8 : 1.6} /> })}
    {[30, 36, 96, 122, 128].map(radius => <path key={radius} d={`M${200 - radius} 0 A${radius} ${radius} 0 0 0 ${200 + radius} 0`} strokeWidth={radius === 96 ? 0.8 : 1.4} />)}
    <path d="M200 8 l7 9 -7 9 -7 -9z" fill="currentColor" stroke="none" />
    <path d="M0 1 H66 M334 1 H400 M1 0 V92 M399 0 V92 M0 10 H50 V28 H28 V50 H10 V92 M400 10 H350 V28 H372 V50 H390 V92" strokeWidth="1.4" />
  </svg>
}
// A certificate border of fine interlaced waves, and a pressed seal with its ribbon.
function Certificate() {
  const wave = flip => `M0 ${flip ? 7 : 3} ${range(8).map(i => `Q${i * 10 + 5} ${(i % 2 === 0) === flip ? 12 : -2} ${i * 10 + 10} ${flip ? 7 : 3}`).join(' ')}`
  const edge = upright => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${upright ? '10 80' : '80 10'}' width='${upright ? 10 : 80}' height='${upright ? 80 : 10}'><g fill='none' stroke='#000' stroke-width='.8'${upright ? " transform='matrix(0 1 1 0 0 0)'" : ''}><path d='${wave(false)}'/><path d='${wave(true)}'/></g></svg>`)}")`
  return <div className="card-motif motif-certificate" aria-hidden="true" style={{ '--edge': edge(false), '--edge-y': edge(true) }}><i /><i /><i /><i /></div>
}
export function Seal() {
  return <svg className="motif-crest motif-seal" viewBox="0 0 120 148" aria-hidden="true" focusable="false">
    <path d="M42 88 L28 144 L46 132 L58 146 L62 92 Z M78 88 L92 144 L74 132 L62 146 L58 92 Z" fill="currentColor" opacity=".72" />
    <polygon points={range(48).map(i => { const a = (i / 48) * Math.PI * 2, d = i % 2 ? 50 : 56; return `${(60 + Math.cos(a) * d).toFixed(1)},${(58 + Math.sin(a) * d).toFixed(1)}` }).join(' ')} fill="currentColor" />
    <g fill="none" stroke="#fffaf0"><circle cx="60" cy="58" r="43" strokeWidth="1.4" /><circle cx="60" cy="58" r="39" strokeWidth=".7" />
      <path d="M60 84 C40 80 32 62 38 42 M60 84 C80 80 88 62 82 42" strokeWidth="1.4" /></g>
    <g fill="#fffaf0">{[[40, 72, -50], [36, 62, -25], [36, 51, -5], [40, 41, 18]].flatMap(([x, y, a]) => [[x, y, a], [120 - x, y, -a]]).map(([x, y, a]) => <ellipse key={`${x}-${y}`} cx={x} cy={y} rx="3" ry="6.4" transform={`rotate(${a} ${x} ${y})`} />)}
      <path d="M60 42 l4.200 8.600 9.400 1.300 -6.800 6.600 1.600 9.400 -8.400 -4.500 -8.400 4.500 1.600 -9.400 -6.800 -6.600 9.400 -1.300z" /></g>
  </svg>
}
// Bunting across the top and balloons drifting up the sides.
const FLAGS = ['#e86a8a', '#f6c35b', '#5fb3a1', '#f2906b', '#8f7bd6']
function Balloon({ x, y, r, color, sway = 0 }) {
  return <g transform={`translate(${x} ${y})`}><path d={`M0 ${r * 1.3} C${sway} ${r * 2.2} ${-sway} ${r * 3} ${sway / 2} ${r * 4}`} fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".5" /><ellipse rx={r} ry={r * 1.2} fill={color} /><path d={`M-4 ${r * 1.32} H4 L0 ${r * 1.14} Z`} fill={color} /><ellipse cx={-r * 0.36} cy={-r * 0.46} rx={r * 0.17} ry={r * 0.32} fill="#fff" opacity=".6" transform={`rotate(24 ${-r * 0.36} ${-r * 0.46})`} /></g>
}
function Party() {
  const flag = (i, n, sag, base) => { const at = t => [t * 400, base + sag * 4 * t * (1 - t)], [x1, y1] = at((i + 0.12) / n), [x2, y2] = at((i + 0.88) / n); return `M${x1.toFixed(1)} ${y1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)} L${((x1 + x2) / 2).toFixed(1)} ${((y1 + y2) / 2 + 27).toFixed(1)} Z` }
  return <div className="card-motif motif-party" aria-hidden="true"><div className="card-confetti" />
    <svg className="party-top" viewBox="0 0 400 110" focusable="false"><path d="M0 6 Q200 82 400 6" fill="none" stroke="currentColor" strokeWidth="1.6" />{range(11).map(i => <path key={i} d={flag(i, 11, 19, 6)} fill={FLAGS[i % 5]} />)}</svg>
    <svg className="party-side" viewBox="0 0 110 260" focusable="false"><Balloon x={34} y={92} r={27} color="#e86a8a" sway={10} /><Balloon x={76} y={58} r={23} color="#f6c35b" sway={-9} /><Balloon x={82} y={124} r={19} color="#5fb3a1" sway={7} /></svg>
    <svg className="party-side is-right" viewBox="0 0 110 260" focusable="false"><Balloon x={34} y={84} r={25} color="#8f7bd6" sway={10} /><Balloon x={78} y={112} r={22} color="#f2906b" sway={-9} /></svg>
  </div>
}

export default function InvitationMotif({ template, imagery, accent, tone }) {
  if (template === 'laurel-crest') return <Seal />
  if (imagery === 'none') return null
  if (template === 'confetti' && ['confetti', 'motif'].includes(imagery)) return <Party />
  if (imagery === 'confetti') return <div className="card-confetti" aria-hidden="true" />
  if (imagery === 'botanical') return <div className="card-motif" aria-hidden="true"><Sprig className="motif-corner is-top-left" /><Sprig className="motif-corner is-bottom-right" /></div>
  if (imagery === 'geometric' || (imagery === 'motif' && template === 'summit')) return <div className="card-motif" aria-hidden="true"><Geometry className="motif-corner is-top-right" /><Geometry className="motif-corner is-bottom-left" /></div>
  if (template === 'sanctuary') return <div className="card-motif" aria-hidden="true"><Arch /></div>
  if (template === 'atelier') return <div className="card-motif motif-atelier" aria-hidden="true"><DecoFan className="deco-fan" /><DecoFan className="deco-fan is-below" /></div>
  if (template === 'laurel') return <Certificate />
  if (template === 'floral') return <PaintedFlorals accent={accent} tone={tone} />
  if (template === 'minimalist') return <div className="card-motif motif-hairline" aria-hidden="true" />
  return null
}

// Summit's backdrop: a lit grid with slow orbits and a small constellation.
const NODES = [[642, 62], [742, 34], [868, 70], [972, 236], [940, 420], [812, 452], [676, 418]]
const LINKS = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [0, 2]]
export function SummitField() {
  return <div className="summit-field" aria-hidden="true"><span className="summit-grid" /><span className="summit-glow" />
    <svg viewBox="0 0 1000 480" preserveAspectRatio="xMaxYMin slice" focusable="false" fill="none" stroke="currentColor">
      <g className="summit-orbits">{[92, 148, 210].map((r, i) => <ellipse key={r} cx="760" cy="226" rx={r * 1.5} ry={r} strokeWidth="1" opacity={0.34 - i * 0.09} strokeDasharray={i === 1 ? '3 9' : undefined} />)}</g>
      {LINKS.map(([a, b], i) => <path key={i} className="summit-link" style={{ '--i': i }} d={`M${NODES[a]} L${NODES[b]}`} pathLength="1" strokeWidth="1" />)}
      {NODES.map(([x, y], i) => <circle key={i} className="summit-node" style={{ '--i': i }} cx={x} cy={y} r={i % 3 === 1 ? 5 : 3.2} fill="currentColor" stroke="none" />)}
    </svg></div>
}
