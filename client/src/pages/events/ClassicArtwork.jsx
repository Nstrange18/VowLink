// The artwork the five original designs (Minimalist, Floral, Atelier, Laurel, Confetti) had
// before the December 2026 refresh. Invitations that were already published keep it until
// their organizer chooses the refreshed artwork, so a live invitation never changes look
// without its organizer's say. See docs/invitation-design-library.md.
import FrameBorder from '../../components/invitation/FrameBorder'
import ThemeOrnaments from '../../components/invitation/ThemeOrnaments'
import { getTemplateLayout, getBlockStyles } from '../../utils/templateLayouts'
import InvitationMotif from './InvitationMotif'
import './invitationClassic.css'

export const REFRESHED_TEMPLATES = ['minimalist', 'floral', 'atelier', 'laurel', 'confetti']
export const usesClassicArtwork = design => design.artwork === 'classic' && REFRESHED_TEMPLATES.includes(design.template)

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

// Minimalist and Floral kept the original wedding block styles for the names.
export function classicNameStyle(design) {
  if (!['minimalist', 'floral'].includes(design.template)) return undefined
  return getBlockStyles('coupleNames', getTemplateLayout(design.template), design.layout === 'centered' ? 'center' : 'left', design.layout !== 'centered', 'invite')
}

// Everything drawn behind the words, exactly as before the refresh.
export default function ClassicArtwork({ design, wedding }) {
  const { template, imagery } = design
  if (['minimalist', 'floral'].includes(template) && imagery === 'motif') return <>
    <FrameBorder frameBorder={getTemplateLayout(template).frameBorder || 'minimalist'} />
    {wedding ? <ThemeOrnaments theme={template} pri={design.accent} sec={design.accent} ter={design.accent} isFreeUser /> : <div className="card-confetti" aria-hidden="true" />}
  </>
  if (imagery === 'none') return null
  if (imagery === 'confetti' || (imagery === 'motif' && template === 'confetti')) return <div className="card-confetti" aria-hidden="true" />
  if (template === 'atelier' && imagery === 'motif') return <div className="card-motif motif-atelier-classic" aria-hidden="true">{['is-top-left', 'is-top-right', 'is-bottom-left', 'is-bottom-right'].map(corner => <Flourish key={corner} className={`motif-flourish ${corner}`} />)}</div>
  if (template === 'laurel' && imagery === 'motif') return <div className="card-motif motif-rule" aria-hidden="true" />
  // Sprigs and geometry did not change; draw them without the design's refreshed motif.
  return <InvitationMotif template="" imagery={imagery} />
}
