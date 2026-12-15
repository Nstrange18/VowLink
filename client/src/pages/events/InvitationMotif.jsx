// Decorative artwork for invitation designs. Inline SVG in currentColor, so
// every motif follows the organizer's accent colour in light and dark tones.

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
function Flourish({ className }) {
  return <svg className={className} viewBox="0 0 80 80" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeLinecap="round">
    <path d="M4 40 V4 H40" strokeWidth="1.6" />
    <path d="M12 34 C 12 18, 18 12, 34 12" strokeWidth="1" opacity=".7" />
    <circle cx="20" cy="20" r="2.4" fill="currentColor" stroke="none" />
  </svg>
}
export function LaurelCrest() {
  const leaf = (x, y, angle, key) => <ellipse key={key} cx={x} cy={y} rx="3.2" ry="7.5" fill="currentColor" opacity=".55" transform={`rotate(${angle} ${x} ${y})`} />
  const side = mirror => [[28, 50, -20], [22, 40, -35], [19, 29, -50], [20, 18, -65], [25, 9, -80]].map(([x, y, angle], index) => leaf(mirror ? 100 - x : x, y, mirror ? -angle : angle, `${mirror}-${index}`))
  return <svg className="motif-crest" viewBox="0 0 100 62" aria-hidden="true" focusable="false">
    <path d="M44 58 C 22 52, 12 32, 24 6 M56 58 C 78 52, 88 32, 76 6" fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".7" />
    {side(false)}{side(true)}
    <path d="M50 20 l3 6 6.5 1 -4.7 4.6 1.1 6.4 -5.9-3.1 -5.9 3.1 1.1-6.4 -4.7-4.6 6.5-1z" fill="currentColor" opacity=".75" />
  </svg>
}

export default function InvitationMotif({ template, imagery }) {
  if (template === 'laurel-crest') return <LaurelCrest />
  if (imagery === 'none') return null
  if (imagery === 'confetti' || (imagery === 'motif' && template === 'confetti')) return <div className="card-confetti" aria-hidden="true" />
  if (imagery === 'botanical') return <div className="card-motif" aria-hidden="true"><Sprig className="motif-corner is-top-left" /><Sprig className="motif-corner is-bottom-right" /></div>
  if (imagery === 'geometric' || (imagery === 'motif' && template === 'summit')) return <div className="card-motif" aria-hidden="true"><Geometry className="motif-corner is-top-right" /><Geometry className="motif-corner is-bottom-left" /></div>
  if (template === 'sanctuary') return <div className="card-motif" aria-hidden="true"><Arch /></div>
  if (template === 'atelier') return <div className="card-motif motif-atelier" aria-hidden="true">{['is-top-left', 'is-top-right', 'is-bottom-left', 'is-bottom-right'].map(corner => <Flourish key={corner} className={`motif-flourish ${corner}`} />)}</div>
  if (template === 'laurel') return <div className="card-motif motif-rule" aria-hidden="true" />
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
