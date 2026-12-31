// Small drawn previews for the invitation Style choices. Inline SVG, so they
// never depend on an icon service and always follow the chosen accent colour.
const line = (x, y, w, o = 1) => <rect x={x} y={y} width={w} height="3" rx="1.5" fill="currentColor" opacity={o} />

const LAYOUT = {
  centered: <>{line(26, 14, 28, .9)}{line(20, 22, 40, .45)}{line(24, 28, 32, .45)}{line(30, 36, 20, .3)}</>,
  left: <>{line(12, 14, 28, .9)}{line(12, 22, 44, .45)}{line(12, 28, 36, .45)}{line(12, 36, 22, .3)}</>,
  split: <><rect x="6" y="6" width="68" height="16" rx="2" fill="var(--thumb-accent)" opacity=".22" />{line(26, 12, 28, .9)}{line(20, 28, 40, .45)}{line(24, 35, 32, .3)}</>,
}
const IMAGERY = {
  motif: <><path d="M8 14 V8 H14 M66 8 H72 V14 M8 36 V42 H14 M72 36 V42 H66" stroke="var(--thumb-accent)" strokeWidth="1.6" fill="none" />{line(28, 20, 24, .7)}{line(32, 27, 16, .35)}</>,
  botanical: <><path d="M10 40 C 16 28, 22 22, 30 18 M16 32 c-6 -2 -6 -8 -2 -10 M22 26 c-2 -6 2 -9 6 -8" stroke="var(--thumb-accent)" strokeWidth="1.5" fill="none" strokeLinecap="round" /><path d="M70 10 C 64 20, 58 26, 50 30 M64 18 c6 2 6 8 2 10" stroke="var(--thumb-accent)" strokeWidth="1.5" fill="none" strokeLinecap="round" opacity=".7" /></>,
  geometric: <><circle cx="10" cy="8" r="14" stroke="var(--thumb-accent)" fill="none" opacity=".6" /><circle cx="10" cy="8" r="22" stroke="var(--thumb-accent)" fill="none" opacity=".3" /><rect x="60" y="30" width="8" height="8" transform="rotate(45 64 34)" stroke="var(--thumb-accent)" fill="none" /></>,
  confetti: <>{[[14, 10, 0], [30, 16, 1], [52, 9, 2], [66, 20, 0], [20, 34, 2], [44, 38, 1], [62, 36, 0], [36, 26, 2]].map(([x, y, k], i) => k === 0 ? <circle key={i} cx={x} cy={y} r="2" fill="var(--thumb-accent)" /> : k === 1 ? <rect key={i} x={x} y={y} width="5" height="2.4" rx="1" transform={`rotate(30 ${x} ${y})`} fill="#e07a8b" /> : <circle key={i} cx={x} cy={y} r="1.6" fill="#5fb3a1" />)}</>,
  none: <>{line(28, 20, 24, .7)}{line(32, 27, 16, .35)}</>,
}
const PLACEMENT = {
  banner: <><rect x="10" y="6" width="60" height="18" rx="2" fill="var(--thumb-accent)" opacity=".55" />{line(26, 30, 28, .8)}{line(30, 37, 20, .35)}</>,
  backdrop: <><rect x="3" y="3" width="74" height="40" rx="3" fill="var(--thumb-accent)" opacity=".3" /><rect x="22" y="9" width="36" height="28" rx="2" fill="var(--thumb-paper, #fff)" opacity=".9" />{line(30, 18, 20, .6)}{line(33, 25, 14, .35)}</>,
  portrait: <><circle cx="40" cy="15" r="9" fill="var(--thumb-accent)" opacity=".55" stroke="var(--thumb-accent)" strokeWidth="1.5" />{line(26, 30, 28, .8)}{line(30, 37, 20, .35)}</>,
}

export function StyleThumb({ kind, value, tone }) {
  const art = { layout: LAYOUT, imagery: IMAGERY, placement: PLACEMENT }[kind]?.[value]
  if (kind === 'tone') return <svg className={`style-thumb is-tone-${value}`} viewBox="0 0 80 46" aria-hidden="true" focusable="false">
    <rect x="1" y="1" width="78" height="44" rx="4" className="thumb-paper" />
    {line(26, 14, 28, .9)}{line(30, 22, 20, .45)}<rect x="34" y="31" width="12" height="1.5" fill="var(--thumb-accent)" />
  </svg>
  return <svg className={`style-thumb${tone === 'dark' ? ' is-tone-dark' : ''}`} viewBox="0 0 80 46" aria-hidden="true" focusable="false">
    <rect x="1" y="1" width="78" height="44" rx="4" className="thumb-paper" />{art}
  </svg>
}
