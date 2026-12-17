import { useId } from 'react'
import { persona, eventMeta, typeLabel } from './eventCatalog'
import { formatEventDate, initials } from './eventFormat'

// One envelope, built the way a paper one is: a lined back, the card, a pocket
// folded from two sides and the bottom, and a flap that carries the seal. Kind
// (classic, modern) sets the cut and the closure; tone sets paper and lining.
const TONES = { wedding: 'romantic', birthday: 'festive' }
export const envelopeTone = type => (type === 'graduation' ? 'romantic' : TONES[persona(type)] || 'sleek')

// Cuts. The flap is drawn in a 1000 x 470 box, the pocket in 1000 x 700.
const FLAP = {
  classic: 'M3 0H997C985 22 962 44 930 70C800 172 676 300 578 412C534 460 466 460 422 412C324 300 200 172 70 70C38 44 15 22 3 0Z',
  modern: 'M6 0H994L880 236C862 274 838 290 796 290H204C162 290 138 274 120 236Z',
}
const LINING = {
  classic: 'M64 0H936C926 14 912 26 894 40C772 136 652 258 558 366C524 404 476 404 442 366C348 258 228 136 106 40C88 26 74 14 64 0Z',
  modern: 'M50 0H950L850 214C836 244 818 256 786 256H214C182 256 164 244 150 214Z',
}
const SIDES = ['M4 0C90 40 350 300 452 408C486 440 486 470 452 494L4 694Z', 'M996 0C910 40 650 300 548 408C514 440 514 470 548 494L996 694Z']
const BOTTOM = 'M6 692C120 604 340 474 438 416C478 392 522 392 562 416C660 474 880 604 994 692C994 697 990 700 984 700H16C10 700 6 697 6 692Z'
const POCKET = { modern: 'M4 0C4 12 10 18 24 18H976C990 18 996 12 996 0V686C996 695 991 700 982 700H18C9 700 4 695 4 686Z' }

function Lining({ id, tone }) {
  return <pattern id={id} width={tone === 'sleek' ? 22 : 74} height={tone === 'sleek' ? 22 : 74} patternUnits="userSpaceOnUse" patternTransform={tone === 'sleek' ? 'rotate(45)' : undefined}>
    {tone === 'sleek' && <path d="M0 0V22" stroke="#fff" strokeWidth="1.6" opacity=".32" />}
    {tone === 'festive' && <g fill="#fff" opacity=".5"><circle cx="14" cy="16" r="5" /><circle cx="52" cy="50" r="5" /><path d="M46 12l12 7-12 7zM10 46h14v5H10z" /></g>}
    {tone === 'romantic' && <g fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" opacity=".46"><path d="M37 72C35 48 39 26 37 4" /><path d="M37 22c-13-1-19-8-20-16 11 0 18 6 20 16M37 34c13-1 19-8 20-16-11 0-18 6-20 16M37 54c-13-1-19-8-20-16 11 0 18 6 20 16M37 66c13-1 19-8 20-16-11 0-18 6-20 16" /></g>}
  </pattern>
}

// A hand-pressed seal: an uneven pool of wax, a struck rim and a raised monogram.
function Wax({ id, text }) {
  return <svg viewBox="0 0 120 120" focusable="false"><defs>
    <radialGradient id={`${id}w`} cx=".34" cy=".26" r=".86"><stop offset="0" className="wax-light" /><stop offset=".46" className="wax-mid" /><stop offset="1" className="wax-deep" /></radialGradient>
    <linearGradient id={`${id}r`} x1=".2" y1=".1" x2=".8" y2=".95"><stop offset="0" className="wax-deep" /><stop offset="1" className="wax-light" /></linearGradient></defs>
    <path d="M60 4C76 2 84 10 95 17C108 25 113 37 113 52C118 66 112 78 106 89C98 103 86 110 71 112C58 119 45 113 33 108C18 102 11 91 8 77C2 63 5 49 11 37C17 21 29 12 43 9C49 6 54 5 60 4Z" fill={`url(#${id}w)`} />
    <circle cx="60" cy="60" r="41" fill={`url(#${id}w)`} stroke={`url(#${id}r)`} strokeWidth="3.4" />
    <circle cx="60" cy="60" r="35.5" fill="none" stroke="#fff" strokeWidth=".8" opacity=".3" />
    <path d="M24 34C32 20 46 13 61 13" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" opacity=".46" />
    <g className="wax-text" textAnchor="middle" fontSize={text.length > 2 ? 27 : 38}><text x="60" y={text.length > 2 ? 70 : 73.6} className="is-cut">{text}</text><text x="60" y={text.length > 2 ? 69 : 72.4}>{text}</text></g>
  </svg>
}

export default function InvitationEnvelope({ kind, event, guest, title }) {
  const id = `env${useId().replace(/[^a-z0-9]/gi, '')}`
  const tone = envelopeTone(event.type)
  const url = name => `url(#${id}${name})`
  const length = guest.guestName.length
  return <div className={`env is-${kind} paper-${tone}`} aria-hidden="true">
    <span className="env-shadow" />
    <svg className="env-back" viewBox="0 0 1000 700" preserveAspectRatio="none" focusable="false"><defs><Lining id={`${id}bl`} tone={tone} /></defs>
      <rect x="2" y="0" width="996" height="700" rx="12" className="paper-edge" /><rect x="22" y="0" width="956" height="680" className="lining" /><rect x="22" y="0" width="956" height="680" fill={url('bl')} /><rect x="2" y="0" width="996" height="700" rx="12" fill="#1a1208" opacity=".22" /></svg>
    <div className="env-card"><small>{event.type === 'custom' ? typeLabel(event) : eventMeta(event.type).eyebrow}</small><strong>{title}</strong>{event.shared.eventDate && <span>{formatEventDate(event.shared.eventDate)}</span>}</div>
    <svg className="env-pocket" viewBox="0 0 1000 700" preserveAspectRatio="none" focusable="false"><defs>
      <filter id={`${id}g`} x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".55 .7" numOctaves="3" seed="4" /><feColorMatrix values="0 0 0 0 .36  0 0 0 0 .28  0 0 0 0 .18  0 0 0 .34 -.09" /><feComposite in2="SourceGraphic" operator="in" result="n" /><feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="n" /></feMerge></filter>
      <filter id={`${id}s`} x="-10%" y="-20%" width="120%" height="140%"><feGaussianBlur stdDeviation="9" /></filter>
      <linearGradient id={`${id}l`} x1="0" x2="1"><stop offset="0" className="paper-hi" /><stop offset="1" className="paper-lo" /></linearGradient>
      <linearGradient id={`${id}rr`} x1="1" x2="0"><stop offset="0" className="paper-mid" /><stop offset="1" className="paper-lo" /></linearGradient>
      <linearGradient id={`${id}b`} x1=".3" y1="0" x2=".6" y2="1"><stop offset="0" className="paper-hi" /><stop offset=".6" className="paper-mid" /><stop offset="1" className="paper-lo" /></linearGradient></defs>
      {kind === 'classic' ? <g filter={url('g')}>
        <path d={SIDES[0]} fill={url('l')} /><path d={SIDES[1]} fill={url('rr')} />
        <path d={BOTTOM} transform="translate(0 -9)" className="fold-shade" filter={url('s')} /><path d={BOTTOM} fill={url('b')} />
      </g> : <path d={POCKET.modern} fill={url('b')} filter={url('g')} />}
      <path d={kind === 'classic' ? BOTTOM : 'M24 18H976'} className="fold-light" />
      {kind === 'classic' && <path d="M4 0C90 40 350 300 452 408M996 0C910 40 650 300 548 408" className="fold-light" />}
    </svg>
    <div className={`env-to${length > 26 ? ' is-long' : ''}`}><small><i />{kind === 'classic' ? 'Especially for' : 'Invitation for'}<i /></small><strong className={length > 16 ? 'is-medium' : undefined}>{guest.guestName}</strong></div>
    <span className="env-cast"><svg viewBox="0 0 1000 470" preserveAspectRatio="none"><path d={FLAP[kind]} /></svg></span>
    <div className="env-flap">
      <span className="flap-face is-outer"><svg viewBox="0 0 1000 470" preserveAspectRatio="none" focusable="false"><defs><linearGradient id={`${id}f`} x1=".35" y1="0" x2=".55" y2="1"><stop offset="0" className="paper-mid" /><stop offset=".5" className="paper-hi" /><stop offset="1" className="paper-mid" /></linearGradient></defs>
        <path d={FLAP[kind]} fill={url('f')} filter={url('g')} /><path d={LINING[kind]} className="flap-press" /><path d={FLAP[kind]} className="fold-light" /></svg>
        <span className="env-seal">{kind === 'classic' ? <Wax id={id} text={initials(event)} /> : <b>Open</b>}</span></span>
      <span className="flap-face is-inner"><svg viewBox="0 0 1000 470" preserveAspectRatio="none" focusable="false"><defs><Lining id={`${id}fl`} tone={tone} /></defs>
        <path d={FLAP[kind]} className="paper-edge" /><path d={LINING[kind]} className="lining" /><path d={LINING[kind]} fill={url('fl')} /></svg></span>
    </div>
  </div>
}

// Cut paper scattered around a celebration: [left %, top %, turn, colour].
const SCRAPS = [[7, 12, 20, 0], [16, 25, -35, 1], [88, 9, 60, 2], [78, 21, 10, 0], [94, 31, -20, 1], [5, 41, 80, 2], [9, 72, 15, 0], [20, 84, -50, 2], [83, 75, 40, 1], [93, 66, -10, 0], [70, 88, 25, 2], [34, 92, 70, 1], [30, 6, -15, 2], [62, 5, 35, 1]]

// The surface the envelope rests on: warm light, and a soft shadow from something just out of view.
export function EnvelopeSurface({ type }) {
  const tone = envelopeTone(type)
  return <div className={`env-surface is-${tone}`} aria-hidden="true"><span className="surface-light" />
    <svg className="surface-shade" viewBox="0 0 800 800" preserveAspectRatio="xMidYMid slice" focusable="false">
      {tone === 'romantic' && [[-40, 120, 24], [840, 610, 204]].map(([x, y, r]) => <g key={x} transform={`translate(${x} ${y}) rotate(${r})`}><path d="M0 0C120 10 250 4 390-34" fill="none" stroke="currentColor" strokeWidth="7" />{[50, 112, 176, 240, 300, 352].map((at, i) => <g key={at} transform={`translate(${at} ${i < 3 ? 6 - i : -2 - (i - 2) * 8})`}><path d="M0 0C10-50 52-78 92-80C88-38 52-4 0 0Z" /><path d="M0 0C28 44 72 56 110 42C92 8 46-10 0 0Z" /></g>)}</g>)}
      {tone === 'festive' && [[90, 110, 46], [720, 170, 62], [60, 640, 70], [700, 690, 44], [400, 40, 30], [250, 770, 34]].map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} />)}
      {tone === 'sleek' && <g transform="rotate(-24 400 400)">{[-60, 170, 560, 790].map(x => <rect key={x} x={x} y="-300" width="112" height="1400" />)}</g>}
    </svg>
    {tone === 'festive' && SCRAPS.map(([x, y, r, k]) => <i key={`${x}-${y}`} className={`surface-scrap is-${k}`} style={{ left: `${x}%`, top: `${y}%`, rotate: `${r}deg` }} />)}</div>
}
