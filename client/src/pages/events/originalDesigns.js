// The original wedding dashboard's designs, in the same registry as the 40-design library,
// so any event can use them. They are drawn by OriginalFront from the original artwork and
// text colours (utils/templateLayouts.js), so they look as they do on the original dashboard.
// Each records the collection it came from (a label only: every design is open on every
// plan since 19 December 2026); the server holds the same list in
// server/utils/originalInvitationDesigns.js.
import { PREMADE_TEMPLATES, getTemplateLayout } from '../../utils/templateLayouts'

export const TIER_NAMES = { free: 'Classic', plus: 'Plus', pro: 'Pro' }
const slug = name => name.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
// Light or dark is read from the original text colours: pale names sit on a dark card.
const luma = hex => { const [r, g, b] = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)); return 0.299 * r + 0.587 * g + 0.114 * b }
const isPale = hex => luma(hex) > 170
// Formal, frame-style art: it suits celebrations and formal occasions of any kind.
const FITS = ['wedding', 'anniversary', 'dinner', 'religious', 'graduation', 'corporate', 'birthday', 'party', 'social']
const fit = { size: 72, width: 380, height: 150, lh: 1.08, k: 0.5 }

// Backgrounds that are dark behind the words, measured from the pictures themselves (the
// centre of each image). Some original layouts still expect a light card here, because the
// art was replaced after the layout was written; those words would be unreadable, so any
// colour that disagrees with its background takes the matching original palette instead.
const DARK_ART = ['template_plus_1', 'Emerald Eucalyptus Frame', 'elegant_gold_frame_with_navy_backdrop', 'Royal Navy Lace Accent', '01_00_23 PM (3)', '01_00_24 PM (9)',
  'template_plus_3', 'Midnight Black Floral2', 'Dark Black Gold Marble', 'Burgundy Velvet Filigree', 'Royal Emerald Gold Frame', 'template_pro_6', 'template_pro_7',
  '01_11_17 PM (1)', '01_11_18 PM (2)', '01_11_18 PM (3)', '01_11_19 PM (4)', '01_11_20 PM (6)', '01_11_22 PM (8)', '01_11_25 PM (9)', '01_11_34 PM (10)']
const ON_DARK = { title: '#D8B76A', subtitle: '#EADFC8', coupleNames: '#FFFFFF', details: '#FFF5E0', divider: '#D8B76A' }
const ON_LIGHT = { title: '#1A2E4A', subtitle: '#7D6B62', coupleNames: '#8C715A', details: '#5A4A42', divider: '#8C715A' }
const readable = (layout, dark) => {
  const base = dark ? ON_DARK : ON_LIGHT, colours = layout.textColorConfig
  const out = Object.fromEntries(Object.keys(base).map(key => [key, /^#[0-9a-f]{6}/i.test(colours[key] || '') && isPale(colours[key].slice(0, 7)) === dark ? colours[key] : base[key]]))
  const fixed = Object.keys(base).some(key => out[key] !== colours[key])
  return { colours: out, shadow: fixed ? (dark ? '0 1px 4px rgba(0,0,0,.6)' : 'none') : layout.contrastHelpers.textShadow || 'none' }
}

function entry({ id, name, tier, theme, background, note }) {
  const layout = getTemplateLayout(theme, background)
  const dark = background ? DARK_ART.some(part => background.includes(part)) : ['stardust', 'forest'].includes(theme)
  const { colours, shadow } = readable(layout, dark)
  // The guest page's accent (buttons, opening seal): the design's gold or ink, never white.
  const accent = [colours.divider, colours.title, '#96702e'].find(hex => /^#[0-9a-f]{6}$/i.test(hex) && luma(hex) <= 215).toLowerCase()
  return { id, category: 'original', name, note, tier, original: { theme, background, dark, colours, shadow }, fits: FITS,
    moods: dark ? ['elegant', 'traditional', 'bold'] : ['romantic', 'elegant', 'traditional'],
    preset: { font: 'signature', layout: 'centered', imagery: 'motif', accent, tone: dark ? 'dark' : 'light' },
    front: { palettes: [['Its own colour', accent], ...[['Antique gold', '#96702e'], ['Champagne', '#b8963a'], ['Rose', '#a8566a'], ['Navy', '#1f3a5f'], ['Sage', '#5f7d63']].filter(([, hex]) => hex !== accent)], fit, photo: 'This design shows the original artwork, so your photo appears on the guest page instead', tones: [dark ? 'dark' : 'light'], fixedColours: true } }
}

export const ORIGINAL_DESIGNS = [
  entry({ id: 'original-stardust', name: 'Stardust', tier: 'pro', theme: 'stardust', note: 'Twinkling stars on a midnight sky' }),
  entry({ id: 'original-forest', name: 'Whimsical Forest', tier: 'pro', theme: 'forest', note: 'A garland of drifting leaves at dusk' }),
  entry({ id: 'original-floral', name: 'Original Floral', tier: 'free', theme: 'floral', note: 'Painted roses and leaves in the corners of a cream card' }),
  entry({ id: 'original-minimalist', name: 'Original Minimalist', tier: 'free', theme: 'minimalist', note: 'Fine corner lines on a quiet cream card' }),
  ...PREMADE_TEMPLATES.map(item => entry({ id: `original-${slug(item.name)}`, name: item.name, tier: item.tier, theme: 'custom', background: item.url, note: `Original ${TIER_NAMES[item.tier]} background` })),
]
export const isOriginal = id => String(id || '').startsWith('original-')
