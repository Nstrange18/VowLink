// Original artwork for the second wave of designs (Universal and Technology). Drawn
// here in code, so every piece is ours to ship and follows the organizer's colour
// through the variables in invitationFrontsLibrary.css. No ids, filters or text in
// the SVG: previews sit side by side, and the image download redraws each one.
const Svg = ({ children, ...rest }) => <svg viewBox="0 0 540 756" preserveAspectRatio="xMidYMid slice" focusable="false" {...rest}>{children}</svg>
const range = count => Array.from({ length: count }, (_, i) => i)
const noise = (i, n) => { const value = Math.sin((i + 1) * 78.233 * n) * 43758.5; return value - Math.floor(value) }

function SignatureLine({ photo }) {
  return <Svg><circle cx="560" cy="300" r="236" className="sl-ring" /><circle cx="560" cy="300" r="196" className="sl-ring is-faint" />
    {!photo && <circle cx="452" cy="104" r="14" className="fill-accent" />}</Svg>
}

const PAPER_TOP = ['M0 0H540V236C470 270 404 186 322 214C238 244 170 172 92 204C52 220 22 246 0 252Z', 'M0 0H540V168C462 200 402 128 318 150C236 172 172 112 92 140C52 154 22 172 0 178Z', 'M0 0H540V96C470 122 400 70 320 88C240 106 170 58 92 78C52 90 22 104 0 108Z']
const PAPER_BOTTOM = ['M0 756H540V560C470 530 410 600 330 578C246 554 176 610 96 586C56 574 24 552 0 548Z', 'M0 756H540V624C466 598 402 652 320 634C238 616 170 666 92 646C52 636 22 620 0 618Z', 'M0 756H540V680C468 660 400 704 320 690C240 676 172 716 94 702C54 694 22 684 0 682Z']
function PaperCut() {
  return <Svg>
    <rect width="540" height="756" className="pc-ground" />
    {PAPER_TOP.map((d, i) => <g key={`t${i}`}><path d={d} transform="translate(0 7)" className="pc-shadow" /><path d={d} className={`pc-${i + 1}`} /></g>)}
    {PAPER_BOTTOM.map((d, i) => <g key={`b${i}`}><path d={d} transform="translate(0 -7)" className="pc-shadow" /><path d={d} className={`pc-${3 - i}`} /></g>)}
    <rect x="70" y="148" width="400" height="436" rx="200" transform="translate(0 8)" className="pc-shadow" />
    <rect x="70" y="148" width="400" height="436" rx="200" className="pc-window" />
    <rect x="84" y="162" width="372" height="408" rx="186" className="pc-edge" />
  </Svg>
}

// The tear-off stub: a perforation, two notches and a printed barcode.
const BARS = range(34).reduce((bars, i) => { const width = 1.5 + Math.round(noise(i, 5) * 3) * 1.6, x = bars.length ? bars.at(-1).next : 382; return [...bars, { i, x, width, next: x + width + 1.6 + (i % 5 === 4 ? 1.6 : 0) }] }, [])
function Ticket() {
  return <Svg>
    <rect x="34" y="34" width="472" height="688" rx="22" className="tk-paper" />
    <circle cx="34" cy="540" r="24" className="tk-notch" /><circle cx="506" cy="540" r="24" className="tk-notch" />
    <path d="M70 540 H470" className="tk-perf" />
    <rect x="56" y="56" width="428" height="460" rx="12" className="tk-frame" />
    <g className="tk-bars">{BARS.map(({ i, x, width }) => <rect key={i} x={x} y="572" width={width} height="122" />)}</g>
  </Svg>
}

const CHIPS = range(150).map(i => {
  const cx = noise(i, 1) * 560 - 10, cy = noise(i, 2) * 776 - 10, r = 4 + noise(i, 3) * (i % 9 === 0 ? 22 : 9), sides = 4 + Math.floor(noise(i, 4) * 3), turn = noise(i, 6) * Math.PI
  return { points: range(sides).map(k => { const a = turn + (k / sides) * Math.PI * 2, d = r * (0.7 + noise(i * 7 + k, 8) * 0.5); return `${(cx + Math.cos(a) * d).toFixed(1)},${(cy + Math.sin(a) * d).toFixed(1)}` }).join(' '), tone: i % 4 }
})
function Terrazzo() {
  return <Svg>
    <rect width="540" height="756" className="tz-stone" />
    {CHIPS.map((chip, i) => <polygon key={i} points={chip.points} className={`tz-${chip.tone}`} />)}
    <path d="M86 712 V292 A184 184 0 0 1 454 292 V712 Z" className="tz-panel" />
    <path d="M100 698 V292 A170 170 0 0 1 440 292 V698 Z" className="tz-line" />
  </Svg>
}

function Bauhaus() {
  return <Svg preserveAspectRatio="xMidYMin slice">
    <rect x="0" y="0" width="180" height="180" className="bh-y" /><path d="M0 180 V0 A180 180 0 0 1 180 180 Z" className="bh-a" />
    <rect x="180" y="0" width="180" height="180" className="bh-p" /><circle cx="270" cy="90" r="70" className="bh-k" />
    <rect x="360" y="0" width="180" height="180" className="bh-t" /><path d="M376 166 L450 22 L524 166 Z" className="bh-k" />
    <rect x="0" y="180" width="180" height="180" className="bh-k" /><path d="M0 180 A90 90 0 0 0 180 180 Z" className="bh-p" /><circle cx="90" cy="300" r="22" className="bh-y" />
    <rect x="180" y="180" width="180" height="180" className="bh-y" /><path d="M360 360 H180 A180 180 0 0 1 360 180 Z" className="bh-a" />
    <rect x="360" y="180" width="180" height="180" className="bh-a" />{range(4).map(i => <rect key={i} x="380" y={202 + i * 38} width="140" height="14" className="bh-p" />)}
    <rect x="0" y="360" width="540" height="10" className="bh-k" />
  </Svg>
}

function Postcard({ photo }) {
  return <Svg>
    {range(30).map(i => <path key={i} d={`M0 ${i * 26 + 8} H540`} className="pc-grain" />)}
    <rect x="24" y="24" width="492" height="342" rx="4" className="pc-mount" />
    {!photo && <g>
      <rect x="32" y="32" width="476" height="326" className="pc-sky" />
      <circle cx="384" cy="150" r="54" className="pc-sun" />
      <path d="M32 238 C110 196 170 216 236 240 C300 262 360 210 430 220 C470 226 492 236 508 244 V358 H32 Z" className="pc-hill" />
      <path d="M32 288 C90 278 140 296 200 290 C270 282 330 300 400 292 C450 286 480 292 508 290 V358 H32 Z" className="pc-sea" />
      <path d="M32 318 C90 310 150 326 210 320 C280 312 340 330 410 322 C456 316 484 322 508 320 V358 H32 Z" className="pc-sea2" />
      <path d="M120 130 q8 -8 15 0 q8 -8 15 0 M166 108 q6 -6 12 0 q6 -6 12 0" className="pc-birds" />
    </g>}
    <path d="M300 404 V722" className="pc-rule" />
    {[566, 602, 638, 674, 710].map(y => <path key={y} d={`M322 ${y} H508`} className="pc-rule" />)}
    <path d="M252 474 q12 -8 24 0 t24 0 t24 0 t24 0 M252 490 q12 -8 24 0 t24 0 t24 0 t24 0 M252 506 q12 -8 24 0 t24 0 t24 0 t24 0" className="pc-wave" />
    <g transform="translate(392 396)"><rect width="112" height="132" className="pc-stamp" />
      {range(12).map(i => <circle key={`h${i}`} cx={i * 10 + 1} cy="0" r="4" className="pc-perf" />)}{range(12).map(i => <circle key={`f${i}`} cx={i * 10 + 1} cy="132" r="4" className="pc-perf" />)}
      {range(14).map(i => <circle key={`l${i}`} cx="0" cy={i * 10 + 1} r="4" className="pc-perf" />)}{range(14).map(i => <circle key={`r${i}`} cx="112" cy={i * 10 + 1} r="4" className="pc-perf" />)}
      <rect x="10" y="10" width="92" height="112" className="fill-accent" /><circle cx="56" cy="56" r="20" className="pc-stamp-sun" />
      <path d="M10 92 C30 82 46 96 66 90 C82 86 94 90 102 88 V122 H10 Z" className="pc-stamp-sea" /></g>
  </Svg>
}

// Aurora is drawn with soft gradients in CSS, so it needs no paths.
const Aurora = () => <><span className="au-glow" /><span className="au-card" /></>

// The giant numeral is the artwork; a thin accent edge finishes the sheet.
const BigDate = () => <Svg><rect x="0" y="0" width="540" height="10" className="fill-accent" /></Svg>

function Terminal() {
  return <Svg>
    <rect x="26" y="34" width="488" height="690" rx="14" className="tm-window" />
    <path d="M26 48 A14 14 0 0 1 40 34 H500 A14 14 0 0 1 514 48 V78 H26 Z" className="tm-bar" /><path d="M26 78 H514" className="tm-rule" />
    <circle cx="54" cy="56" r="7" className="tm-red" /><circle cx="78" cy="56" r="7" className="tm-amber" /><circle cx="102" cy="56" r="7" className="tm-green" />
    {range(20).map(i => <rect key={i} x="40" y={104 + i * 30} width="10" height="2" className="tm-gutter" />)}
  </Svg>
}

const TRACES = ['M0 96 H58 L82 120 V300', 'M0 140 H36 L58 162 V420 L80 442 V520', 'M540 70 H470 L446 94 V190', 'M540 150 H500 L482 168 V380 L504 402 V560', 'M150 0 V34 L172 56 H330', 'M392 0 V40', 'M0 640 H40 L64 616 V560', 'M540 640 H506 L480 614 V590',
  'M120 602 V570 L96 546 H0', 'M180 602 V560 L160 540 V520', 'M240 602 V548', 'M300 602 V548', 'M360 602 V560 L380 540 V520', 'M420 602 V570 L444 546 H540',
  'M120 718 V744', 'M200 718 V756', 'M280 718 V740 L300 756', 'M360 718 V756', 'M440 718 V744 L460 756']
const PADS = [[82, 300], [80, 520], [446, 190], [504, 560], [330, 56], [392, 40], [64, 560], [480, 590], [160, 520], [240, 548], [300, 548], [380, 520], [120, 744], [440, 744]]
function Circuit() {
  return <Svg>
    <g className="cb-dots">{range(14).flatMap(row => range(10).map(col => <circle key={`${row}-${col}`} cx={27 + col * 54} cy={27 + row * 54} r="1.2" />))}</g>
    <g className="cb-trace">{TRACES.map(d => <path key={d} d={d} />)}</g>
    {PADS.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="6" className="cb-pad" />)}
    {[[58, 210], [36, 140], [482, 290], [470, 70], [172, 56]].map(([x, y]) => <circle key={`v${x}-${y}`} cx={x} cy={y} r="3.4" className="cb-via" />)}
  </Svg>
}

function Blueprint() {
  return <Svg>
    <g className="bp-minor">{range(31).map(i => <path key={`x${i}`} d={`M${i * 18} 0 V756`} />)}{range(43).map(i => <path key={`y${i}`} d={`M0 ${i * 18} H540`} />)}</g>
    <g className="bp-major">{range(7).map(i => <path key={`X${i}`} d={`M${i * 90} 0 V756`} />)}{range(9).map(i => <path key={`Y${i}`} d={`M0 ${i * 90} H540`} />)}</g>
    <rect x="18" y="18" width="504" height="720" className="bp-frame" />
    <g className="bp-ink"><circle cx="150" cy="158" r="74" /><circle cx="150" cy="158" r="40" /><path d="M60 158 H240 M150 68 V248" className="bp-center" />
      <path d="M150 158 L202 106" /><path d="M196 104 l8 0 l-2 8" /><path d="M66 262 H234 M66 254 V270 M234 254 V270" /><path d="M72 262 l10 -4 v8 z M228 262 l-10 -4 v8 z" />
      <path d="M396 66 L476 112 V204 L396 250 L316 204 V112 Z M316 112 L396 158 L476 112 M396 158 V250" /><path d="M396 66 V158 M316 204 L396 158 M476 204 L396 158" className="bp-hidden" />
      <path d="M300 112 V204 M292 112 H308 M292 204 H308" /><path d="M300 120 l-4 10 h8 z M300 196 l-4 -10 h8 z" /></g>
  </Svg>
}

const WAVE = range(34).map(i => { const level = (Math.sin(i / 2.3) + 1) / 2 * 0.65 + (Math.sin(i / 0.9 + 1) + 1) / 2 * 0.35; return Math.max(1, Math.round(level * 7)) })
function Keynote({ photo }) {
  return photo ? null : <Svg>{WAVE.flatMap((count, i) => range(count).flatMap(k => [-1, 1].filter(side => k > 0 || side === 1).map(side => <circle key={`${i}-${k}-${side}`} cx={50 + i * 13.4} cy={470 + side * k * 11} r="3" className="kn-dot" opacity={1 - k * 0.11} />)))}</Svg>
}

export const LIBRARY_ART = { 'signature-line': SignatureLine, 'paper-cut': PaperCut, ticket: Ticket, terrazzo: Terrazzo, bauhaus: Bauhaus, postcard: Postcard, aurora: Aurora, 'big-date': BigDate, terminal: Terminal, circuit: Circuit, blueprint: Blueprint, keynote: Keynote }

// Lettering that belongs to the artwork, printed as text so it stays sharp and readable.
export function LibraryExtras({ template, facts }) {
  if (template === 'postcard') return <span className="pc-postmark" aria-hidden="true"><b>{facts.undated ? 'Soon' : facts.month.slice(0, 3)}</b><i>{facts.undated ? '' : facts.year}</i></span>
  if (template === 'terminal') return <span className="tm-title" aria-hidden="true">~/invitations — zsh</span>
  return null
}
