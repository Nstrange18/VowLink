// Original artwork for the third wave of designs (Wedding, Birthday, Heritage, Graduation
// and Technology). Drawn here in code, so every piece is ours to ship and follows the
// organizer's colour through the variables in invitationFrontsWave3.css. No ids, filters
// or text in the SVG: previews sit side by side, and the image download redraws each one.
const Svg = ({ children, ...rest }) => <svg viewBox="0 0 540 756" preserveAspectRatio="xMidYMid slice" focusable="false" {...rest}>{children}</svg>
const range = count => Array.from({ length: count }, (_, i) => i)
const noise = (i, n) => { const value = Math.sin((i + 1) * 78.233 * n) * 43758.5; return value - Math.floor(value) }
const f = value => value.toFixed(1)

// ---------- Pressed Botanical ----------
// A frond along a curve: leaflets alternate sides and shrink towards the tip.
function frond([x0, y0], [cx, cy], [x1, y1], count, size) {
  return range(count).map(i => {
    const t = 0.08 + (i / count) * 0.9, u = 1 - t
    const x = u * u * x0 + 2 * u * t * cx + t * t * x1, y = u * u * y0 + 2 * u * t * cy + t * t * y1
    const dx = 2 * u * (cx - x0) + 2 * t * (x1 - cx), dy = 2 * u * (cy - y0) + 2 * t * (y1 - cy)
    const side = i % 2 ? 1 : -1, along = Math.atan2(dy, dx) * 180 / Math.PI
    return { x, y, angle: along + side * 52, length: size * (1 - t * 0.7) }
  })
}
const Leaf = ({ x, y, angle, length, className }) => <path d={`M0 0 C${f(length * 0.3)} ${f(-length * 0.26)} ${f(length * 0.8)} ${f(-length * 0.2)} ${f(length)} 0 C${f(length * 0.8)} ${f(length * 0.2)} ${f(length * 0.3)} ${f(length * 0.26)} 0 0 Z`} transform={`translate(${f(x)} ${f(y)}) rotate(${f(angle)})`} className={className} />
const FERN = frond([30, 330], [70, 120], [236, 34], 22, 52)
const FERN_SMALL = frond([18, 250], [30, 150], [104, 92], 12, 30)
const SPRIG = frond([532, 590], [470, 680], [392, 740], 11, 30)
const BLOOMS = [[474, 664, 18], [512, 616, 13], [430, 716, 12]]
function PressedBotanical({ photo }) {
  return <Svg>
    <path d="M22 26 C120 20 260 30 380 22 C440 18 492 24 518 22 C522 140 514 300 520 420 C524 560 516 660 518 734 C400 740 280 728 150 736 C90 738 46 732 22 734 C18 600 26 460 20 320 C16 200 24 100 22 26 Z" className="pb-deckle" />
    <path d="M30 330 Q70 120 236 34" className="pb-stem" />
    {FERN.map((leaf, i) => <Leaf key={`f${i}`} {...leaf} className={i % 3 ? 'pb-leaf' : 'pb-leaf is-light'} />)}
    <path d="M18 250 Q30 150 104 92" className="pb-stem" />
    {FERN_SMALL.map((leaf, i) => <Leaf key={`s${i}`} {...leaf} className="pb-leaf is-light" />)}
    <path d="M532 590 Q470 680 392 740" className="pb-stem" />
    {SPRIG.map((leaf, i) => <Leaf key={`g${i}`} {...leaf} className={i % 2 ? 'pb-leaf' : 'pb-leaf is-light'} />)}
    {BLOOMS.map(([x, y, r]) => <g key={`${x}`} transform={`translate(${x} ${y})`}>
      {range(5).map(k => <ellipse key={k} cx="0" cy={-r * 0.62} rx={r * 0.42} ry={r * 0.62} transform={`rotate(${k * 72})`} className="pb-petal" />)}
      <circle r={r * 0.26} className="pb-heart" /></g>)}
    {!photo && <path d="M232 132 C250 118 262 122 270 136 C278 122 290 118 308 132" className="pb-flourish" />}
  </Svg>
}

// ---------- Deco Fan ----------
const RAYS = range(15).map(i => { const a0 = Math.PI + (i / 15) * Math.PI, a1 = Math.PI + ((i + 1) / 15) * Math.PI; return { i, d: `M270 262 L${f(270 + Math.cos(a0) * 200)} ${f(262 + Math.sin(a0) * 200)} A200 200 0 0 1 ${f(270 + Math.cos(a1) * 200)} ${f(262 + Math.sin(a1) * 200)} Z` } })
const STEP = 'M54 92 H92 V54 H448 V92 H486 V664 H448 V702 H92 V664 H54 Z'
const STEP_IN = 'M68 104 H104 V68 H436 V104 H472 V652 H436 V688 H104 V652 H68 Z'
function DecoFan() {
  return <Svg>
    <path d={STEP} className="dc-line" /><path d={STEP_IN} className="dc-line is-fine" />
    {RAYS.map(({ i, d }) => <path key={i} d={d} className={i % 2 ? 'dc-ray' : 'dc-ray is-dark'} />)}
    {[200, 160, 120].map(r => <path key={r} d={`M${270 - r} 262 A${r} ${r} 0 0 1 ${270 + r} 262`} className="dc-arc" />)}
    <path d="M60 262 H480" className="dc-line" />
    <path d="M230 688 A40 40 0 0 1 310 688" className="dc-arc" />
    {[[92, 92], [448, 92], [92, 664], [448, 664]].map(([x, y]) => <path key={`${x}${y}`} d={`M${x} ${y - 9} L${x + 9} ${y} L${x} ${y + 9} L${x - 9} ${y} Z`} className="dc-gem" />)}
  </Svg>
}

// ---------- Lace Medallion ----------
function LaceMedallion() {
  return <Svg>
    <g className="lc-dots">{range(13).flatMap(row => range(10).map(col => <circle key={`${row}-${col}`} cx={27 + col * 54 + (row % 2) * 27} cy={20 + row * 60} r="2" />))}</g>
    <g transform="translate(270 372)">
      {range(40).map(i => <circle key={`s${i}`} cx={f(Math.cos(i / 40 * Math.PI * 2) * 236)} cy={f(Math.sin(i / 40 * Math.PI * 2) * 236)} r="22" className="lc-paper" />)}
      <circle r="236" className="lc-paper" />
      {range(40).map(i => <circle key={`h${i}`} cx={f(Math.cos(i / 40 * Math.PI * 2) * 238)} cy={f(Math.sin(i / 40 * Math.PI * 2) * 238)} r="5" className="lc-hole" />)}
      <circle r="216" className="lc-line" />
      {range(36).map(i => <ellipse key={`p${i}`} cx="0" cy="-200" rx="7" ry="14" transform={`rotate(${i * 10})`} className="lc-petal" />)}
      {range(72).map(i => <circle key={`d${i}`} cx={f(Math.cos(i / 72 * Math.PI * 2) * 178)} cy={f(Math.sin(i / 72 * Math.PI * 2) * 178)} r="2.2" className="lc-hole" />)}
      <circle r="168" className="lc-line is-fine" />
    </g>
  </Svg>
}

// ---------- Starlit ----------
const STARS = range(90).map(i => ({ x: noise(i, 1) * 540, y: noise(i, 2) * 560, r: 0.6 + noise(i, 3) * 1.6, o: 0.35 + noise(i, 4) * 0.6 }))
const CONSTELLATION = [[118, 138], [164, 96], [222, 120], [262, 84], [318, 112]]
function Starlit({ photo }) {
  return <Svg>
    <rect width="540" height="756" className="st-sky" />
    {STARS.map(({ x, y, r, o }, i) => <circle key={i} cx={f(x)} cy={f(y)} r={f(r)} className="st-star" opacity={f(o)} />)}
    {!photo && <><path d={`M${CONSTELLATION.map(p => p.join(' ')).join(' L')}`} className="st-join" />
      {CONSTELLATION.map(([x, y], i) => <circle key={`c${i}`} cx={x} cy={y} r={i === 1 || i === 3 ? 5 : 3} className="st-bright" />)}
      <path d="M432 64 A58 58 0 1 0 486 150 A46 46 0 1 1 432 64 Z" className="st-moon" /></>}
    <path d="M0 640 C80 600 150 620 220 640 C300 662 380 602 460 610 C500 614 524 626 540 632 V756 H0 Z" className="st-hill is-far" />
    <path d="M0 690 C100 660 180 690 260 682 C340 674 420 650 540 676 V756 H0 Z" className="st-hill" />
  </Svg>
}

// ---------- Icing Drip ----------
const DRIPS = [[0, 96], [46, 150], [92, 112], [140, 188], [196, 120], [248, 160], [300, 104], [352, 176], [404, 122], [452, 156], [500, 110], [540, 96]]
// Each drip hangs from the icing with straight sides and a rounded end.
const ICING = `M0 0 V96 ${DRIPS.slice(1).map(([x, y], i) => { const px = DRIPS[i][0], g = x - px, a = px + g * 0.24, b = px + g * 0.76, r = (b - a) / 2
  return `L${f(a - 6)} 96 Q${f(a)} 96 ${f(a)} 104 V${f(y - r)} C${f(a)} ${f(y + r * 0.3)} ${f(b)} ${f(y + r * 0.3)} ${f(b)} ${f(y - r)} V104 Q${f(b)} 96 ${f(b + 6)} 96 L${x} 96` }).join(' ')} V0 Z`
const SPRINKLE_TONES = ['sp-a', 'sp-1', 'sp-2', 'sp-3', 'sp-4']
const SPRINKLES = range(70).map(i => ({ x: 10 + noise(i, 1) * 520, y: 200 + noise(i, 2) * 540, turn: noise(i, 3) * 180, tone: SPRINKLE_TONES[i % 5] })).filter(({ x, y }) => !(x > 70 && x < 470 && y > 240 && y < 640))
function IcingDrip() {
  return <Svg>
    <path d={ICING} transform="translate(0 8)" className="ic-shadow" /><path d={ICING} className="ic-icing" />
    {range(9).map(i => <ellipse key={i} cx={30 + i * 60} cy="40" rx="16" ry="5" className="ic-shine" />)}
    {SPRINKLES.map(({ x, y, turn, tone }, i) => <rect key={i} x="-9" y="-2.6" width="18" height="5.2" rx="2.6" transform={`translate(${f(x)} ${f(y)}) rotate(${f(turn)})`} className={tone} />)}
  </Svg>
}

// ---------- Mirror Ball ----------
const TILES = range(11).flatMap(row => {
  const lat = -Math.PI / 2 + ((row + 0.5) / 11) * Math.PI, ring = Math.cos(lat), cols = Math.max(3, Math.round(18 * ring))
  return range(cols).map(col => { const lon = -Math.PI / 2 + ((col + 0.5) / cols) * Math.PI, x = Math.sin(lon) * ring, w = 9.4 * ring * Math.cos(lon) + 1
    return { key: `${row}-${col}`, x: 270 + x * 116, y: 196 + Math.sin(lat) * 116, w: Math.max(2, w * 2), h: 18, light: noise(row * 31 + col, 7) } })
})
const SPARKS = [[108, 118, 18], [430, 80, 14], [470, 300, 20], [72, 330, 12], [380, 360, 10], [150, 40, 9]]
const Spark = ({ x, y, r }) => <path d={`M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r} Z`} className="mb-spark" />
function MirrorBall({ photo }) {
  return <Svg>
    {range(7).map(i => { const a = (200 + i * 23) * Math.PI / 180; return <path key={i} d={`M270 196 L${f(270 + Math.cos(a) * 720)} ${f(196 - Math.sin(a) * 720)} L${f(270 + Math.cos(a + 0.05) * 720)} ${f(196 - Math.sin(a + 0.05) * 720)} Z`} className="mb-beam" /> })}
    <path d="M270 0 V80" className="mb-string" />
    {!photo && <><circle cx="270" cy="196" r="120" className="mb-ball" />
      {TILES.map(({ key, x, y, w, h, light }) => <rect key={key} x={f(x - w / 2)} y={f(y - h / 2)} width={f(w)} height={h} rx="1.5" className={light > 0.82 ? 'mb-tile is-flash' : light > 0.45 ? 'mb-tile' : 'mb-tile is-dim'} />)}
      <circle cx="270" cy="196" r="120" className="mb-rim" /></>}
    {SPARKS.map(([x, y, r]) => <Spark key={`${x}`} x={x} y={y} r={r} />)}
  </Svg>
}

// ---------- Pixel Party ----------
const HEART = ['.11.11.', '1111111', '1111111', '.11111.', '..111..', '...1...']
const STAR = ['...1...', '...1...', '1111111', '.11111.', '.11.11.', '1.....1']
const COIN = ['.111.', '11.11', '11.11', '11.11', '.111.']
const Sprite = ({ map, x, y, size, className }) => <g className={className}>{map.flatMap((line, r) => [...line].map((cell, c) => cell === '1' ? <rect key={`${r}-${c}`} x={x + c * size} y={y + r * size} width={size} height={size} /> : null))}</g>
function PixelParty() {
  return <Svg>
    <g className="px-grid">{range(30).map(i => <path key={`x${i}`} d={`M${i * 18} 0 V756`} />)}{range(42).map(i => <path key={`y${i}`} d={`M0 ${i * 18} H540`} />)}</g>
    <rect x="18" y="18" width="504" height="720" className="px-frame" />
    <Sprite map={HEART} x={52} y={96} size={8} className="px-heart" /><Sprite map={HEART} x={420} y={150} size={6} className="px-heart" />
    <Sprite map={STAR} x={430} y={84} size={8} className="px-star" /><Sprite map={STAR} x={58} y={420} size={6} className="px-star" />
    {[[96, 178], [462, 440], [70, 300]].map(([x, y]) => <Sprite key={x} map={COIN} x={x} y={y} size={5} className="px-coin" />)}
    {range(15).map(i => <g key={i}><rect x={i * 36} y="684" width="36" height="36" className={i % 2 ? 'px-block' : 'px-block is-alt'} /><rect x={i * 36 + 4} y="688" width="10" height="4" className="px-shine" /></g>)}
    {range(30).map(i => <rect key={`g${i}`} x={i * 18} y="720" width="18" height="18" className={i % 3 ? 'px-ground' : 'px-ground is-alt'} />)}
  </Svg>
}

// ---------- Adire Indigo ----------
const MOTIFS = [
  () => <><circle cx="45" cy="45" r="30" /><circle cx="45" cy="45" r="19" /><circle cx="45" cy="45" r="8" /></>,
  () => <>{range(4).flatMap(r => range(4).map(c => <circle key={`${r}${c}`} cx={18 + c * 18} cy={18 + r * 18} r="3.2" className="ad-fill" />))}</>,
  () => <><path d="M10 10 L80 80 M80 10 L10 80" /><path d="M45 10 V80 M10 45 H80" className="is-fine" /></>,
  () => <path d="M10 22 L22 10 L34 22 L46 10 L58 22 L70 10 L80 20 M10 46 L22 34 L34 46 L46 34 L58 46 L70 34 L80 44 M10 70 L22 58 L34 70 L46 58 L58 70 L70 58 L80 68" />,
  () => <><path d="M45 45 m-4 0 a4 4 0 1 1 8 0 a8 8 0 1 1 -16 0 a12 12 0 1 1 24 0 a16 16 0 1 1 -32 0 a20 20 0 1 1 40 0 a24 24 0 1 1 -48 0 a28 28 0 1 1 56 0" /></>,
  () => <>{range(5).map(i => <path key={i} d={`M${14 + i * 15.5} 10 V80`} className={i % 2 ? 'is-fine' : ''} />)}<path d="M10 30 H80 M10 60 H80" className="is-fine" /></>,
]
function AdireIndigo() {
  return <Svg>
    <rect width="540" height="756" className="ad-ground" />
    {range(9).flatMap(row => range(6).map(col => { const Motif = MOTIFS[(row * 2 + col * 5 + (row % 2) * 3) % MOTIFS.length]
      return <g key={`${row}-${col}`} transform={`translate(${col * 90} ${row * 90 - 18})`} className="ad-motif"><rect x="2" y="2" width="86" height="86" className="ad-tile" /><Motif /></g> }))}
    <rect x="56" y="158" width="428" height="494" className="ad-panel" />
    <rect x="68" y="170" width="404" height="470" className="ad-edge" />
  </Svg>
}

// ---------- Coral Beads ----------
// Strands hang like a necklace: points along a sagging curve, coral with a gold bead
// every sixth place.
function strand(sag, y0, count, r) {
  return range(count).map(i => { const t = i / (count - 1), x = 40 + t * 460; return { x, y: y0 + Math.sin(t * Math.PI) * sag, r: i % 6 === 3 ? r * 0.8 : r, gold: i % 6 === 3 } })
}
const STRANDS = [strand(110, 40, 25, 10), strand(150, 30, 29, 9), strand(190, 20, 33, 8)]
const Bead = ({ x, y, r, gold }) => <g><circle cx={f(x)} cy={f(y)} r={f(r)} className={gold ? 'cb-gold' : 'cb-coral'} /><circle cx={f(x - r * 0.35)} cy={f(y - r * 0.35)} r={f(r * 0.28)} className="cb-shine" /></g>
function CoralBeads({ photo }) {
  return <Svg>
    <rect x="20" y="20" width="500" height="716" className="cb-frame" />
    {STRANDS.map((beads, s) => <g key={s}><path d={`M${beads.map(b => `${f(b.x)} ${f(b.y)}`).join(' L')}`} className="cb-thread" />{beads.map((bead, i) => <Bead key={i} {...bead} />)}</g>)}
    {!photo && <g transform="translate(270 238)"><circle r="34" className="cb-gold" /><circle r="25" className="cb-clasp" />{range(12).map(i => <circle key={i} cx={f(Math.cos(i / 12 * Math.PI * 2) * 29.5)} cy={f(Math.sin(i / 12 * Math.PI * 2) * 29.5)} r="2.4" className="cb-shine" />)}<circle r="11" className="cb-coral" /></g>}
    <g transform="translate(0 756) scale(1 -1)">{strand(26, 40, 25, 7).map((bead, i) => <Bead key={i} {...bead} />)}</g>
  </Svg>
}

// ---------- Cap Toss ----------
const CAPS = [[110, 120, 1, -18], [300, 70, 0.8, 12], [440, 170, 1.1, 24], [210, 230, 0.7, -6], [70, 300, 0.6, 30], [380, 300, 0.75, -26]]
function Cap({ x, y, scale, turn }) {
  return <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${scale})`}>
    <path d="M-34 8 V26 C-34 38 34 38 34 26 V8" className="ct-band" />
    <path d="M0 -26 L66 0 L0 26 L-66 0 Z" className="ct-top" /><path d="M0 -26 L66 0 L0 26 L-66 0 Z" className="ct-edge" />
    <path d="M0 0 L42 10 V44" className="ct-tassel" /><rect x="38" y="42" width="8" height="18" rx="3" className="ct-tassel-end" /><circle r="4" className="ct-button" />
  </g>
}
const BITS = range(40).map(i => ({ x: noise(i, 1) * 540, y: noise(i, 2) * 380, turn: noise(i, 3) * 180, tone: i % 3 }))
function CapToss({ photo }) {
  return <Svg>
    {BITS.map(({ x, y, turn, tone }, i) => <rect key={i} x="-4" y="-7" width="8" height="14" transform={`translate(${f(x)} ${f(y)}) rotate(${f(turn)})`} className={`ct-bit is-${tone}`} />)}
    {!photo && CAPS.map(([x, y, scale, turn]) => <Cap key={`${x}`} x={x} y={y} scale={scale} turn={turn} />)}
    {photo && <><Cap x={470} y={330} scale={0.62} turn={18} /><Cap x={80} y={346} scale={0.5} turn={-22} /></>}
    <path d="M44 372 H496" className="ct-rule" />
  </Svg>
}

// ---------- Yearbook ----------
function Yearbook({ photo }) {
  return <Svg>
    {range(20).map(i => <path key={i} d={`M0 ${120 + i * 32} H540`} className="yb-rule" />)}
    <path d="M84 0 V756" className="yb-margin" />
    {[150, 378, 606].map(y => <g key={y}><circle cx="40" cy={y} r="15" className="yb-hole-ring" /><circle cx="40" cy={y} r="12" className="yb-hole" /></g>)}
    <g transform="rotate(4 398 190)">
      <rect x="304" y="66" width="190" height="236" className="yb-polaroid-shadow" transform="translate(4 6)" />
      <rect x="304" y="66" width="190" height="236" className="yb-polaroid" />
      {!photo && <g><rect x="316" y="78" width="166" height="166" className="yb-snap" /><circle cx="440" cy="116" r="16" className="yb-snap-sun" /><path d="M316 244 L370 170 L404 212 L430 186 L482 244 Z" className="yb-snap-hill" /></g>}
      <rect x="360" y="50" width="78" height="26" transform="rotate(-6 399 63)" className="yb-tape" />
    </g>
    <path d="M458 372 l9 -22 l9 22 l-22 -14 h26 z" className="yb-doodle" />
    <path d="M150 112 l22 -10 l22 10 l-22 10 z M160 117 v10 c0 6 24 6 24 0 v-10 M194 112 v14" className="yb-doodle" />
    <path d="M120 716 C170 708 230 724 300 712 C360 702 420 718 470 708" className="yb-doodle is-wave" />
  </Svg>
}

// ---------- Orbit ----------
const ORBITS = [[110, 40], [170, 64], [232, 90], [300, 118]]
const PLANETS = [[0, 0.8, 7], [1, 3.6, 10], [2, 2.2, 6], [3, 5.1, 13]]
const DUST = range(70).map(i => ({ x: noise(i, 1) * 540, y: noise(i, 2) * 756, r: 0.5 + noise(i, 3) * 1.2 }))
function Orbit({ photo }) {
  return <Svg>
    {DUST.map(({ x, y, r }, i) => <circle key={i} cx={f(x)} cy={f(y)} r={f(r)} className="ob-dust" />)}
    <path d="M270 0 V420 M0 236 H540" className="ob-cross" />
    <g transform="rotate(-16 270 236)">
      {ORBITS.map(([rx, ry]) => <ellipse key={rx} cx="270" cy="236" rx={rx} ry={ry} className="ob-orbit" />)}
      {PLANETS.map(([o, a, r]) => { const [rx, ry] = ORBITS[o]; return <circle key={o} cx={f(270 + Math.cos(a) * rx)} cy={f(236 + Math.sin(a) * ry)} r={r} className={o === 3 ? 'ob-planet is-accent' : 'ob-planet'} /> })}
    </g>
    {!photo && <><circle cx="270" cy="236" r="64" className="ob-halo" /><circle cx="270" cy="236" r="44" className="ob-sun" /></>}
    {[[44, 44], [496, 44]].map(([x, y]) => <path key={x} d={`M${x - 10} ${y} H${x + 10} M${x} ${y - 10} V${y + 10}`} className="ob-mark" />)}
  </Svg>
}

export const WAVE3_ART = { 'pressed-botanical': PressedBotanical, 'deco-fan': DecoFan, 'lace-medallion': LaceMedallion, starlit: Starlit, 'icing-drip': IcingDrip, 'mirror-ball': MirrorBall, 'pixel-party': PixelParty, 'adire-indigo': AdireIndigo, 'coral-beads': CoralBeads, 'cap-toss': CapToss, yearbook: Yearbook, orbit: Orbit }

// Lettering that belongs to the artwork, printed as text so it stays sharp and readable.
export function Wave3Extras({ template, facts }) {
  if (template === 'pixel-party') return <span className="px-hud" aria-hidden="true"><b>Player 1</b><i>{facts.undated ? 'Level ??' : `Level ${facts.day}`}</i></span>
  return null
}
