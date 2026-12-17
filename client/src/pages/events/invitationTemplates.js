// The invitation design library. One entry per design; the gallery, editor, guest
// page and downloaded image all read it, so adding a design is:
//   1. an entry here, 2. its artwork in InvitationFrontArt.jsx,
//   3. a section in invitationFronts.css, 4. its id in server/utils/eventInvitationContracts.js.
//
// fits      event types it is recommended for ('all' = any)
// moods     the filters it appears under (see MOODS), strongest first
// keywords  words in the event name, category or description that suggest it
// preset    settings applied when it is chosen; every one can then be changed
// front     present on the designs with their own composition:
//   palettes  the colours it was drawn for (any custom colour also works)
//   fit       how the headline is sized: { size, width, height, lh, k } in 540ths of the
//             card width. k is the average letter width of its typeface.
//   photo     how the organizer's photo is framed, in their words
//   tones     paper tones it supports
export const MOODS = [['elegant', 'Elegant'], ['modern', 'Modern'], ['romantic', 'Romantic'], ['fun', 'Fun'], ['bold', 'Bold'], ['traditional', 'Traditional'], ['professional', 'Professional'], ['minimal', 'Minimal']]
export const moodName = id => MOODS.find(([key]) => key === id)?.[1] || ''

const own = { font: 'signature', layout: 'centered', imagery: 'motif' }
export const INVITATION_TEMPLATES = [
  { id: 'modern-romance', name: 'Modern Romance', note: 'Staggered names on a sweep of deep colour', fits: ['wedding', 'anniversary', 'dinner'], moods: ['romantic', 'modern', 'elegant'], keywords: /love|engage|proposal|bridal|valentine/i,
    preset: { ...own, accent: '#8a3446', tone: 'light' },
    front: { palettes: [['Wine', '#8a3446'], ['Rosewood', '#a85a55'], ['Olive', '#5d6a45'], ['Midnight', '#2c3a5c'], ['Plum', '#63405f']], fit: { size: 98, width: 420, height: 112, lh: 1, k: 0.47 }, photo: 'In the arch above your names', tones: ['light', 'dark'] } },
  { id: 'royal-heritage', name: 'Royal Heritage', note: 'Velvet, a gilded frame and a monogram', fits: ['wedding', 'anniversary', 'dinner', 'corporate'], moods: ['elegant', 'traditional', 'romantic'], keywords: /gala|royal|\bball\b|award|banquet|jubilee|coronation|black.?tie/i,
    preset: { ...own, accent: '#7a1f2e', tone: 'dark' },
    front: { palettes: [['Burgundy', '#7a1f2e'], ['Emerald', '#17573a'], ['Navy', '#213a6b'], ['Onyx', '#26262a']], fit: { size: 60, width: 360, height: 72, lh: 1.08, k: 0.64 }, photo: 'In the crest', tones: ['dark'] } },
  { id: 'golden-hour', name: 'Golden Hour', note: 'A low sun, long light and a big name', fits: ['birthday', 'party', 'social', 'anniversary', 'dinner'], moods: ['fun', 'bold', 'modern'], keywords: /sunset|beach|pool|summer|rooftop|picnic|brunch|concert|festival/i,
    preset: { ...own, accent: '#e2622e', tone: 'dark' },
    front: { palettes: [['Sunset', '#e2622e'], ['Rose dusk', '#d1486b'], ['Lagoon', '#1c8f8a'], ['Violet hour', '#7a4fc0']], fit: { size: 104, width: 460, height: 220, lh: 0.98, k: 0.63 }, photo: 'Inside the sun', tones: ['dark'] } },
  { id: 'pop-art', name: 'Pop Art Party', note: 'Comic bursts, halftone and loud lettering', fits: ['birthday', 'party', 'social', 'graduation'], moods: ['fun', 'bold'], keywords: /party|carnival|games?\b|comic|fun ?day|kids|birthday|karaoke|cosplay/i,
    preset: { ...own, accent: '#ef2f6b', tone: 'light' },
    front: { palettes: [['Hot pink', '#ef2f6b'], ['Electric blue', '#1f6bff'], ['Tangerine', '#ff6a13'], ['Lime', '#3fae2a']], fit: { size: 124, width: 380, height: 190, lh: 0.98, k: 0.49 }, photo: 'In a comic panel', tones: ['light'] } },
  { id: 'neon-grid', name: 'Neon Grid', note: 'Glowing type over an endless grid', fits: ['conference', 'seminar', 'community', 'party'], moods: ['modern', 'bold', 'professional'], keywords: /tech|\bdev|code|coding|hack|software|data|cyber|\bai\b|web|cloud|start.?up|gaming|robot|crypto|digital|engineer/i,
    preset: { ...own, accent: '#19c8f5', tone: 'dark' },
    front: { palettes: [['Cyan', '#19c8f5'], ['Ultraviolet', '#8b5cff'], ['Acid green', '#4be37a'], ['Magenta', '#ff4fa3']], fit: { size: 66, width: 452, height: 178, lh: 1.06, k: 0.74 }, photo: 'In a lit window above the title', tones: ['dark'] } },
  { id: 'corporate-editorial', name: 'Corporate Editorial', note: 'A magazine cover for serious occasions', fits: ['corporate', 'conference', 'seminar', 'community'], moods: ['professional', 'minimal', 'elegant'], keywords: /summit|launch|annual|\bagm\b|board|briefing|forum|workshop|seminar|business|leadership|finance/i,
    preset: { ...own, accent: '#c2410c', tone: 'light' },
    front: { palettes: [['Signal', '#c2410c'], ['Cobalt', '#1d4ed8'], ['Forest', '#166044'], ['Graphite', '#3b4252']], fit: { size: 82, width: 468, height: 250, lh: 0.98, k: 0.5 }, photo: 'A wide picture under the headline', tones: ['light', 'dark'] } },
  { id: 'heritage-patterns', name: 'Heritage Patterns', note: 'Woven geometry and a medallion', fits: ['wedding', 'religious', 'community', 'anniversary', 'birthday'], moods: ['traditional', 'bold', 'elegant'], keywords: /tradition|cultur|heritage|introduction|igba|nkwu|engagement|naming|chief|coronation|\baso\b|owambe|festival|family|kingdom|new yam/i,
    preset: { ...own, accent: '#a63d1f', tone: 'light' },
    front: { palettes: [['Terracotta', '#a63d1f'], ['Indigo', '#26386f'], ['Forest', '#1e5b40'], ['Aubergine', '#5d2348']], fit: { size: 66, width: 430, height: 72, lh: 1.04, k: 0.57 }, photo: 'In the medallion', tones: ['light', 'dark'] } },
  { id: 'photo-story', name: 'Photo Story', note: 'Your picture fills the card', fits: ['all'], moods: ['modern', 'minimal', 'romantic'], keywords: /photo|film|portrait|reunion|memor|journey|tribute/i, wantsPhoto: true,
    preset: { ...own, accent: '#c98a4b', tone: 'dark' },
    front: { palettes: [['Amber', '#c98a4b'], ['Sea', '#3f8ea3'], ['Moss', '#6f8a52'], ['Mauve', '#a06a94']], fit: { size: 84, width: 470, height: 178, lh: 1, k: 0.49 }, photo: 'Fills the whole card', tones: ['dark'] } },
  { id: 'minimalist', name: 'Minimalist', note: 'Quiet type and generous space', fits: ['all'], moods: ['minimal', 'modern', 'elegant'], preset: { accent: '#96702e', font: 'classic', layout: 'centered', imagery: 'motif', tone: 'light' } },
  { id: 'floral', name: 'Floral', note: 'Painted roses and soft paper', fits: ['wedding', 'anniversary', 'birthday', 'dinner', 'social'], moods: ['romantic', 'elegant', 'traditional'], keywords: /garden|bridal|\btea\b|mother|shower/i, preset: { accent: '#a0566a', font: 'classic', layout: 'centered', imagery: 'motif', tone: 'light' } },
  { id: 'atelier', name: 'Atelier', note: 'Art deco fans in navy and gold leaf', fits: ['wedding', 'anniversary', 'dinner', 'corporate', 'conference'], moods: ['elegant', 'romantic'], keywords: /gala|award|deco|gatsby|cocktail/i, preset: { accent: '#96702e', font: 'editorial', layout: 'centered', imagery: 'motif', tone: 'dark' } },
  { id: 'summit', name: 'Summit', note: 'Confident type for professional events', fits: ['conference', 'seminar', 'corporate', 'community'], moods: ['professional', 'modern'], keywords: /summit|tech|product|conference|meetup/i, preset: { accent: '#1f3a5f', font: 'modern', layout: 'left', imagery: 'geometric', tone: 'light' } },
  { id: 'laurel', name: 'Laurel', note: 'A sealed certificate for milestones', fits: ['graduation', 'anniversary', 'corporate', 'seminar'], moods: ['traditional', 'professional', 'elegant'], keywords: /graduat|convocation|award|honou?r|induction|class of|matric/i, preset: { accent: '#96702e', font: 'classic', layout: 'centered', imagery: 'motif', tone: 'light' } },
  { id: 'sanctuary', name: 'Sanctuary', note: 'A calm arch for services and blessings', fits: ['religious', 'wedding', 'community', 'dinner'], moods: ['traditional', 'minimal', 'elegant'], keywords: /church|service|thanksgiving|prayer|dedication|christening|baptism|worship|blessing|memorial/i, preset: { accent: '#96702e', font: 'classic', layout: 'centered', imagery: 'motif', tone: 'light' } },
  { id: 'confetti', name: 'Confetti', note: 'Balloons, bunting and bright paper', fits: ['birthday', 'party', 'social', 'graduation'], moods: ['fun'], keywords: /party|birthday|kids|baby|shower/i, preset: { accent: '#c8503a', font: 'script', layout: 'centered', imagery: 'confetti', tone: 'light' } },
  { id: 'artwork', name: 'Your own artwork', note: 'Upload a finished flyer or invitation', fits: [], moods: [], own: true, preset: { ...own, accent: '#96702e', tone: 'light' },
    front: { palettes: [], fit: { size: 64, width: 440, height: 220, lh: 1.04, k: 0.5 }, photo: 'Shown whole, never cropped', tones: ['light', 'dark'] } },
  { id: 'blank', name: 'Start blank', note: 'A plain card you style yourself', fits: ['all'], moods: ['minimal'], preset: { accent: '#26303f', font: 'modern', layout: 'centered', imagery: 'none', tone: 'light' } },
]
export const templateOf = id => INVITATION_TEMPLATES.find(template => template.id === id) || INVITATION_TEMPLATES.find(template => template.id === 'minimalist')
export const templateName = id => templateOf(id).name
export const templateFits = (template, type) => template.fits.includes('all') || template.fits.includes(type)

// Plain rules, so an organizer can be told why a design was suggested. Nothing is sent
// anywhere and nothing is hidden: "All" always lists the whole library.
export function recommendTemplates(event, { mood = '', hasPhoto = false } = {}) {
  const words = [event.shared?.title, event.shared?.description, event.host?.customCategory].filter(Boolean).join(' ')
  return INVITATION_TEMPLATES.filter(template => !template.own).map((template, index) => {
    const reasons = []
    let score = -index / 100
    if (mood && template.moods.includes(mood)) { score += 6 - template.moods.indexOf(mood); reasons.push(moodName(mood)) }
    if (template.keywords && words && template.keywords.test(words)) { score += 4; reasons.push('Suits your event name') }
    if (template.fits.includes(event.type)) { score += 3; reasons.push('Suits this kind of event') }
    else if (template.fits.includes('all')) score += 1
    if (template.wantsPhoto && hasPhoto) { score += 3; reasons.push('Uses your photo') }
    return { template, score, reason: reasons[0] || '' }
  }).sort((a, b) => b.score - a.score)
}

// The size a headline can be printed at inside its box: long words and long titles step
// down instead of breaking. Works in 540ths of the card width, so it never measures.
export function headlineSize(text, { size, width, height, lh, k }) {
  const words = String(text || '').trim().split(/\s+/)
  // M and W take about half as much room again as an average letter.
  const room = word => word.length + (word.match(/[mw]/gi)?.length || 0) * 0.6
  const longest = Math.max(...words.map(room))
  for (let next = size; next > 20; next *= 0.95) {
    const perLine = width / (next * k)
    let lines = 1, used = 0
    for (const word of words) {
      if (used && used + 1 + room(word) > perLine) { lines += 1; used = room(word) }
      else used += (used ? 1 : 0) + room(word)
    }
    if (longest <= perLine && lines * next * lh <= height + 1) return Math.round(next)
  }
  return 20
}

// Painted backgrounds ship with VowLink; the one nearest the chosen colour is used.
const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16))
export const nearest = (hex, options) => {
  const from = rgb(hex)
  return options.map(([value, file]) => [rgb(value).reduce((sum, part, i) => sum + (part - from[i]) ** 2, 0), file]).sort((a, b) => a[0] - b[0])[0][1]
}
export const painted = file => `/templates/${encodeURIComponent(file)}`
