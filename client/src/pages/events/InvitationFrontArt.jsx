import { nearest, painted } from './invitationTemplates'
import { LIBRARY_ART } from './InvitationFrontArtLibrary'
import { WAVE3_ART } from './InvitationFrontArtWave3'

// Original artwork for the designs with their own composition. Inline SVG coloured by
// the variables in invitationFronts.css, so it follows the organizer's colour.
const VELVETS = [['#7a1f2e', 'Burgundy Velvet Filigree.webp'], ['#17573a', 'Royal Emerald Gold Frame.webp'], ['#213a6b', 'elegant_gold_frame_with_navy_backdrop.webp'], ['#26262a', 'Dark Black Gold Marble.webp']]
const Svg = ({ children, ...rest }) => <svg viewBox="0 0 540 756" preserveAspectRatio="xMidYMid slice" focusable="false" {...rest}>{children}</svg>
const range = count => Array.from({ length: count }, (_, i) => i)
const noise = (i, n) => { const value = Math.sin((i + 1) * 78.233 * n) * 43758.5; return value - Math.floor(value) }

function Rose({ x, y, s = 1, r = 0 }) {
  return <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`} className="rose" strokeWidth={1.6 / s} strokeLinecap="round" strokeLinejoin="round">
    <path d="M37 2 C48 6 48 24 36 32 C24 44 2 48 -14 41 C-24 40 -32 34 -33 24 C-46 22 -50 4 -45 -18 C-44 -32 -32 -42 -20 -42 C-10 -53 12 -54 24 -44 C36 -43 45 -32 44 -20 C50 -13 46 -4 37 2 Z" />
    <path d="M18 -13 C28 -22 38 -12 37 2 C36 20 22 33 4 33 C-14 33 -30 24 -36 10 C-42 -3 -38 -18 -28 -25 C-18 -38 6 -42 20 -33 C26 -29 29 -24 29 -19" />
    <path d="M0 4 C-9 2 -9 -10 1 -11 C11 -11 13 1 4 7 C-6 13 -19 5 -16 -8 C-13 -22 8 -25 18 -13 C28 0 20 18 4 21 C-15 24 -31 8 -28 -11" />
  </g>
}
function Sprig({ d, leaves }) {
  return <g className="sprig" strokeWidth="1.5" strokeLinecap="round"><path d={d} fill="none" />{leaves.map(([x, y, r, s = 1], i) => <path key={i} transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`} d="M0 0 C10 -16 30 -20 46 -12 C36 4 16 10 0 0 M4 -1 C16 -6 28 -10 40 -11" />)}</g>
}

function ModernRomance({ photo }) {
  return <>
    <Svg><ellipse cx="300" cy="742" rx="500" ry="402" className="fill-accent" /><ellipse cx="322" cy="766" rx="500" ry="402" fill="none" className="line-soft" strokeWidth="1.2" /></Svg>
    {!photo && <Svg className="art-ink"><ellipse cx="346" cy="196" rx="140" ry="178" className="fill-blush" /><ellipse cx="330" cy="186" rx="140" ry="178" fill="none" stroke="currentColor" strokeWidth="1.1" opacity=".5" />
      <Sprig d="M300 236 C250 290 214 308 178 312" leaves={[[236, 290, 196], [214, 302, 148, 0.8], [262, 274, 120, 0.8]]} />
      <Sprig d="M392 120 C426 82 440 48 438 14" leaves={[[408, 102, -10], [430, 66, -150, 0.9], [438, 36, -40, 0.8]]} />
      <Sprig d="M396 210 C450 196 480 180 506 148" leaves={[[440, 198, 20, 0.9], [470, 180, -64, 0.8]]} />
      <Sprig d="M290 120 C250 102 226 74 218 40" leaves={[[256, 102, 170, 0.8], [232, 74, -70, 0.8]]} />
      <Rose x={262} y={252} s={0.92} r={24} /><Rose x={424} y={254} s={0.78} r={-30} /><Rose x={344} y={170} s={1.5} r={-8} /></Svg>}
  </>
}
function RoyalHeritage({ accent }) {
  return <img className="art-painted" src={painted(nearest(accent, VELVETS))} alt="" decoding="async" />
}
function GoldenHour({ photo }) {
  return <>
    <Svg><circle cx="270" cy="300" r="250" className="sun-halo" /><circle cx="270" cy="300" r="200" className="sun-halo" />
      {!photo && <><circle cx="270" cy="300" r="158" className="sun" />{range(7).map(i => { const half = Math.sqrt(158 ** 2 - (24 + i * 20) ** 2) + 2; return <rect key={i} x={270 - half} y={324 + i * 20} width={half * 2} height={3 + i * 1.9} className="sun-cut" /> })}</>}</Svg>
    <Svg preserveAspectRatio="xMidYMax slice"><path d="M0 566 C90 520 170 528 250 552 C340 578 430 520 540 540 V756 H0 Z" className="hill-far" /><path d="M0 610 C120 566 210 604 310 598 C410 592 470 566 540 580 V756 H0 Z" className="hill-near" /></Svg>
    <Svg className="birds" fill="none" strokeWidth="2.4" strokeLinecap="round"><path d="M72 206 q9 -9 17 0 q9 -9 17 0" /><path d="M112 178 q7 -7 13 0 q7 -7 13 0" /><path d="M440 152 q8 -8 15 0 q8 -8 15 0" /></Svg>
  </>
}
const burst = (points, outer, inner) => range(points * 2).map(i => {
  const angle = (i / (points * 2)) * Math.PI * 2, r = i % 2 ? inner : outer * (i % 4 ? 0.94 : 1.05)
  return `${(270 + Math.cos(angle) * r * 1.04).toFixed(1)},${(326 + Math.sin(angle) * r).toFixed(1)}`
}).join(' ')
// Halftone drawn as circles: patterns and masks need ids, which would clash between previews.
const DOTS = range(17).flatMap(row => range(31 - (row % 2)).map(col => [col * 18 + (row % 2) * 9, row * 16 + 6, 6.2 * (1 - row / 17)]))
function PopArt() {
  return <Svg>
    {range(16).map(i => <path key={i} d="M270 326 L-520 248 L-520 404 Z" transform={`rotate(${i * 22.5} 270 326)`} className="pop-ray" />)}
    <g className="pop-dot">{DOTS.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} />)}</g>
    <polygon points={burst(17, 262, 200)} transform="translate(9 11)" className="pop-ink" /><polygon points={burst(17, 262, 200)} className="pop-paper" strokeWidth="5" strokeLinejoin="round" />
    <polygon points={burst(17, 236, 184)} className="fill-accent" opacity=".13" />
    <path d="M478 66 l-34 52 24 -3 -22 46 62 -62 -27 3 22 -36z" className="pop-paper" strokeWidth="4" strokeLinejoin="round" />
    <path d="M52 500 l12 24 27 4 -20 19 5 27 -24 -13 -24 13 5 -27 -20 -19 27 -4z" className="pop-cyan" strokeWidth="4" strokeLinejoin="round" />
  </Svg>
}
function NeonGrid({ photo }) {
  return <>
    <Svg className="neon-stars">{range(46).map(i => <circle key={i} cx={noise(i, 1) * 540} cy={noise(i, 2) * 430} r={0.7 + noise(i, 3) * 1.3} fill="currentColor" opacity={0.2 + noise(i, 4) * 0.6} />)}</Svg>
    {!photo && <Svg className="neon-ring" fill="none"><path d="M412 44 L494 91 V185 L412 232 L330 185 V91 Z" strokeWidth="2.5" strokeLinejoin="round" /><path d="M330 91 L412 138 L494 91 M412 138 V232" strokeWidth="2.5" /><path d="M412 91 L453 114.5 V161.5 L412 185 L371 161.5 V114.5 Z M371 114.5 L412 138 L453 114.5" strokeWidth="1.6" className="neon-second" /></Svg>}
    <Svg className="neon-floor" preserveAspectRatio="xMidYMax slice"><g fill="none" strokeWidth="1.3">{range(21).map(i => <path key={i} d={`M${270 + (i - 10) * 22} 480 L${270 + (i - 10) * 150} 756`} />)}{range(10).map(i => <path key={`h${i}`} d={`M0 ${480 + i * i * 3.4} H540`} />)}</g><path d="M0 480 H540" className="neon-horizon" strokeWidth="3" /></Svg>
  </>
}
function Woven({ rows, transform }) {
  return <g transform={transform}><rect width="540" height={rows * 45} className="weave-base" />{range(12).map(i => <g key={i} transform={`translate(${i * 45} 0)`}>
    <path d="M0 0 H45 L22.5 30 Z" className="weave-a" /><path d="M11 0 H34 L22.5 15 Z" className="weave-b" /><path d="M0 45 L22.5 30 L45 45 Z" className="weave-c" />
    {rows > 1 && <><rect y="45" width="45" height="45" className={i % 2 ? 'weave-d' : 'weave-a'} /><path d="M22.5 49 L41 67.5 L22.5 86 L4 67.5 Z" className="weave-b" /><path d="M22.5 58 L32 67.5 L22.5 77 L13 67.5 Z" className={i % 2 ? 'weave-a' : 'weave-d'} /></>}
    {rows > 2 && <><rect y="90" width="45" height="45" className="weave-c" /><path d="M0 90 L45 135 M0 112.5 L22.5 135 M22.5 90 L45 112.5" className="weave-line" /><path d="M0 135 L22.5 112 L45 135 Z" className="weave-a" /></>}
  </g>)}</g>
}
function HeritagePatterns({ photo }) {
  return <>
    <Svg preserveAspectRatio="xMidYMin slice"><Woven rows={3} /><path d="M0 141 H540 M0 148 H540" className="weave-rule" />
      <circle cx="270" cy="158" r="94" className="weave-paper" /><circle cx="270" cy="158" r="84" className="weave-a" /><circle cx="270" cy="158" r="75" className="weave-paper" />
      {range(28).map(i => <path key={i} d="M270 85 l7 12 h-14z" transform={`rotate(${i * (360 / 28)} 270 158)`} className={i % 2 ? 'weave-c' : 'weave-a'} />)}
      {!photo && <circle cx="270" cy="158" r="56" className="weave-ring" />}</Svg>
    <Svg preserveAspectRatio="xMidYMax slice"><path d="M0 660 H540 M0 653 H540" className="weave-rule" /><Woven rows={2} transform="translate(0 756) scale(1 -1)" /></Svg>
  </>
}
function PhotoStory({ photo }) {
  return <>{!photo && <Svg><rect width="540" height="756" className="story-base" /><circle cx="392" cy="196" r="84" className="story-sun" /><path d="M-40 250 C120 120 240 330 400 250 C500 200 560 230 600 190 V800 H-40 Z" className="story-1" /><path d="M-40 420 C90 300 230 470 360 350 C460 260 540 330 600 270 V800 H-40 Z" className="story-2" /><path d="M-40 560 C140 440 250 600 400 500 C500 430 560 470 600 440 V800 H-40 Z" className="story-3" /></Svg>}<span className="story-shade" /></>
}

// Swiss blocks and arcs that hold the picture's place until there is one.
export const EditorialPlate = () => <div className="f-plate" aria-hidden="true"><svg viewBox="0 0 468 234" preserveAspectRatio="xMidYMid slice" focusable="false">
  <rect width="468" height="234" className="p2" /><path d="M0 234 V117 A117 117 0 0 1 117 234 Z M117 117 A117 117 0 0 0 234 0 H117 Z M468 0 V117 A117 117 0 0 1 351 0 Z" className="p1" /><path d="M234 0 H351 V117 A117 117 0 0 1 234 0 Z M117 234 A117 117 0 0 1 234 117 V234 Z" className="p3" /><circle cx="292.500" cy="175.500" r="58.500" className="p1" /><rect x="351" y="117" width="117" height="117" className="p4" /><path d="M351 234 A117 117 0 0 1 468 117 V234 Z" className="p3" /><path d="M0 0 H117 V117 A117 117 0 0 1 0 0 Z" className="p4" />
</svg></div>

const ART = { 'modern-romance': ModernRomance, 'royal-heritage': RoyalHeritage, 'golden-hour': GoldenHour, 'pop-art': PopArt, 'neon-grid': NeonGrid, 'heritage-patterns': HeritagePatterns, 'photo-story': PhotoStory, ...LIBRARY_ART, ...WAVE3_ART }
export default function InvitationFrontArt({ template, accent, photo }) {
  const Art = ART[template]
  return Art ? <div className="front-art" aria-hidden="true"><Art accent={accent} photo={photo} /></div> : null
}
