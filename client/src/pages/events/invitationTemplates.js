import { ORIGINAL_DESIGNS } from './originalDesigns'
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
// category  the gallery shelf it sits on (see CATEGORIES); every design still suits any event
export const CATEGORIES = [['universal', 'Universal'], ['technology', 'Technology & Professional'], ['wedding', 'Wedding & Romantic'], ['birthday', 'Birthday & Celebration'], ['heritage', 'Heritage & Cultural'], ['graduation', 'Graduation & Milestone'], ['original', 'Original collection']]
export const categoryName = id => CATEGORIES.find(([key]) => key === id)?.[1] || ''
export const MOODS = [['elegant', 'Elegant'], ['modern', 'Modern'], ['romantic', 'Romantic'], ['fun', 'Fun'], ['bold', 'Bold'], ['traditional', 'Traditional'], ['professional', 'Professional'], ['minimal', 'Minimal']]
export const moodName = id => MOODS.find(([key]) => key === id)?.[1] || ''

const own = { font: 'signature', layout: 'centered', imagery: 'motif' }
export const INVITATION_TEMPLATES = [
  { id: 'modern-romance', category: 'wedding', name: 'Modern Romance', note: 'Staggered names on a sweep of deep colour', fits: ['wedding', 'anniversary', 'dinner'], moods: ['romantic', 'modern', 'elegant'], keywords: /love|engage|proposal|bridal|valentine/i,
    preset: { ...own, accent: '#8a3446', tone: 'light' },
    front: { palettes: [['Wine', '#8a3446'], ['Rosewood', '#a85a55'], ['Olive', '#5d6a45'], ['Midnight', '#2c3a5c'], ['Plum', '#63405f']], fit: { size: 98, width: 420, height: 112, lh: 1, k: 0.47 }, photo: 'In the arch above your names', tones: ['light', 'dark'] } },
  { id: 'royal-heritage', category: 'wedding', name: 'Royal Heritage', note: 'Velvet, a gilded frame and a monogram', fits: ['wedding', 'anniversary', 'dinner', 'corporate'], moods: ['elegant', 'traditional', 'romantic'], keywords: /gala|royal|\bball\b|award|banquet|jubilee|coronation|black.?tie/i,
    preset: { ...own, accent: '#7a1f2e', tone: 'dark' },
    front: { palettes: [['Burgundy', '#7a1f2e'], ['Emerald', '#17573a'], ['Navy', '#213a6b'], ['Onyx', '#26262a']], fit: { size: 60, width: 360, height: 72, lh: 1.08, k: 0.64 }, photo: 'In the crest', tones: ['dark'] } },
  { id: 'golden-hour', category: 'birthday', name: 'Golden Hour', note: 'A low sun, long light and a big name', fits: ['birthday', 'party', 'social', 'anniversary', 'dinner'], moods: ['fun', 'bold', 'modern'], keywords: /sunset|beach|pool|summer|rooftop|picnic|brunch|concert|festival/i,
    preset: { ...own, accent: '#e2622e', tone: 'dark' },
    front: { palettes: [['Sunset', '#e2622e'], ['Rose dusk', '#d1486b'], ['Lagoon', '#1c8f8a'], ['Violet hour', '#7a4fc0']], fit: { size: 104, width: 460, height: 220, lh: 0.98, k: 0.63 }, photo: 'Inside the sun', tones: ['dark'] } },
  { id: 'pop-art', category: 'birthday', name: 'Pop Art Party', note: 'Comic bursts, halftone and loud lettering', fits: ['birthday', 'party', 'social', 'graduation'], moods: ['fun', 'bold'], keywords: /party|carnival|games?\b|comic|fun ?day|kids|birthday|karaoke|cosplay/i,
    preset: { ...own, accent: '#ef2f6b', tone: 'light' },
    front: { palettes: [['Hot pink', '#ef2f6b'], ['Electric blue', '#1f6bff'], ['Tangerine', '#ff6a13'], ['Lime', '#3fae2a']], fit: { size: 124, width: 380, height: 190, lh: 0.98, k: 0.49 }, photo: 'In a comic panel', tones: ['light'] } },
  { id: 'neon-grid', category: 'technology', name: 'Neon Grid', note: 'Glowing type over an endless grid', fits: ['conference', 'seminar', 'community', 'party'], moods: ['modern', 'bold', 'professional'], keywords: /tech|\bdev|code|coding|hack|software|data|cyber|\bai\b|web|cloud|start.?up|gaming|robot|crypto|digital|engineer/i,
    preset: { ...own, accent: '#19c8f5', tone: 'dark' },
    front: { palettes: [['Cyan', '#19c8f5'], ['Ultraviolet', '#8b5cff'], ['Acid green', '#4be37a'], ['Magenta', '#ff4fa3']], fit: { size: 66, width: 452, height: 178, lh: 1.06, k: 0.74 }, photo: 'In a lit window above the title', tones: ['dark'] } },
  { id: 'corporate-editorial', category: 'technology', name: 'Corporate Editorial', note: 'A magazine cover for serious occasions', fits: ['corporate', 'conference', 'seminar', 'community'], moods: ['professional', 'minimal', 'elegant'], keywords: /summit|launch|annual|\bagm\b|board|briefing|forum|workshop|seminar|business|leadership|finance/i,
    preset: { ...own, accent: '#c2410c', tone: 'light' },
    front: { palettes: [['Signal', '#c2410c'], ['Cobalt', '#1d4ed8'], ['Forest', '#166044'], ['Graphite', '#3b4252']], fit: { size: 82, width: 468, height: 250, lh: 0.98, k: 0.5 }, photo: 'A wide picture under the headline', tones: ['light', 'dark'] } },
  { id: 'heritage-patterns', category: 'heritage', name: 'Heritage Patterns', note: 'Woven geometry and a medallion', fits: ['wedding', 'religious', 'community', 'anniversary', 'birthday'], moods: ['traditional', 'bold', 'elegant'], keywords: /tradition|cultur|heritage|introduction|igba|nkwu|engagement|naming|chief|coronation|\baso\b|owambe|festival|family|kingdom|new yam/i,
    preset: { ...own, accent: '#a63d1f', tone: 'light' },
    front: { palettes: [['Terracotta', '#a63d1f'], ['Indigo', '#26386f'], ['Forest', '#1e5b40'], ['Aubergine', '#5d2348']], fit: { size: 66, width: 430, height: 72, lh: 1.04, k: 0.57 }, photo: 'In the medallion', tones: ['light', 'dark'] } },
  { id: 'photo-story', category: 'universal', name: 'Photo Story', note: 'Your picture fills the card', fits: ['all'], moods: ['modern', 'minimal', 'romantic'], keywords: /photo|film|portrait|reunion|memor|journey|tribute/i, wantsPhoto: true,
    preset: { ...own, accent: '#c98a4b', tone: 'dark' },
    front: { palettes: [['Amber', '#c98a4b'], ['Sea', '#3f8ea3'], ['Moss', '#6f8a52'], ['Mauve', '#a06a94']], fit: { size: 84, width: 470, height: 178, lh: 1, k: 0.49 }, photo: 'Fills the whole card', tones: ['dark'] } },
  // ---- Universal: compositions that suit any occasion ----
  { id: 'signature-line', category: 'universal', name: 'Signature Line', note: 'A tall serif headline beside one fine rule', fits: ['all'], moods: ['minimal', 'elegant', 'modern'], keywords: /dinner|soir[eé]e|evening|cocktail|private|intimate/i,
    preset: { ...own, accent: '#9a6b3f', tone: 'light' },
    front: { palettes: [['Bronze', '#9a6b3f'], ['Ink blue', '#2d4a7a'], ['Sage', '#5f7d62'], ['Claret', '#7d2f3a'], ['Charcoal', '#3a3a40']], fit: { size: 112, width: 410, height: 300, lh: 0.96, k: 0.4 }, photo: 'A tall print beside the headline', tones: ['light', 'dark'] } },
  { id: 'paper-cut', category: 'universal', name: 'Paper Cut', note: 'Layered paper waves around a cut-out window', fits: ['all'], moods: ['fun', 'modern', 'elegant'], keywords: /kids|baby|shower|spring|garden|craft|picnic/i,
    preset: { ...own, accent: '#2f7f88', tone: 'light' },
    front: { palettes: [['Lagoon', '#2f7f88'], ['Coral', '#d7604a'], ['Lilac', '#8a6cc2'], ['Marigold', '#d9952b'], ['Leaf', '#4f8a4a']], fit: { size: 72, width: 300, height: 150, lh: 1.02, k: 0.5 }, photo: 'In a round window above the names', tones: ['light'] } },
  { id: 'ticket', category: 'universal', name: 'Ticket Stub', note: 'An admit-one ticket with a tear-off stub', fits: ['all'], moods: ['fun', 'bold', 'modern'], keywords: /concert|show|gig|festival|premiere|screening|movie|cinema|theat|launch party|comedy/i,
    preset: { ...own, accent: '#e0452b', tone: 'dark' },
    front: { palettes: [['Signal red', '#e0452b'], ['Cobalt', '#2f5be0'], ['Teal', '#119c8c'], ['Plum', '#8c3a8a'], ['Mustard', '#d39a12']], fit: { size: 120, width: 400, height: 250, lh: 0.9, k: 0.43 }, photo: 'Across the top of the ticket', tones: ['dark', 'light'] } },
  { id: 'terrazzo', category: 'universal', name: 'Terrazzo', note: 'Speckled stone and a soft arched panel', fits: ['all'], moods: ['modern', 'minimal', 'elegant'], keywords: /brunch|lunch|shower|housewarming|open house|\bhome\b|\btea\b/i,
    preset: { ...own, accent: '#c0674a', tone: 'light' },
    front: { palettes: [['Clay', '#c0674a'], ['Pine', '#3f6b57'], ['Dusk blue', '#4b6a9b'], ['Ochre', '#c99231'], ['Mulberry', '#8a3f62']], fit: { size: 70, width: 290, height: 140, lh: 1.02, k: 0.52 }, photo: 'In the top of the arch', tones: ['light'] } },
  { id: 'bauhaus', category: 'universal', name: 'Bauhaus', note: 'Primary shapes on a grid and heavy type', fits: ['all'], moods: ['bold', 'modern', 'fun'], keywords: /\bart\b|design|gallery|exhibit|studio|creative|museum|architect/i,
    preset: { ...own, accent: '#d6402b', tone: 'light' },
    front: { palettes: [['Vermilion', '#d6402b'], ['Primary blue', '#1f4fbf'], ['Racing green', '#1c6b4a'], ['Tangerine', '#ec7a1c']], fit: { size: 70, width: 460, height: 116, lh: 0.95, k: 0.74 }, photo: 'In the large circle', tones: ['light'] } },
  { id: 'postcard', category: 'universal', name: 'Postcard', note: 'A picture side, a stamp and a handwritten note', fits: ['all'], moods: ['fun', 'traditional', 'romantic'], keywords: /reunion|trip|travel|vacation|holiday|homecoming|farewell|send.?off|retreat|getaway/i,
    preset: { ...own, accent: '#2f6f9f', tone: 'light' },
    front: { palettes: [['Seaside', '#2f6f9f'], ['Terracotta', '#c2582f'], ['Olive', '#6b7a35'], ['Rose', '#b84d6e']], fit: { size: 80, width: 236, height: 160, lh: 0.98, k: 0.47 }, photo: 'On the picture side', tones: ['light'] } },
  { id: 'aurora', category: 'universal', name: 'Aurora', note: 'Glowing colour behind a frosted card', fits: ['all'], moods: ['modern', 'bold', 'elegant'], keywords: /night|gala|celebrat|awards?|glow|launch|anniversary|new year/i,
    preset: { ...own, accent: '#7a5cff', tone: 'dark' },
    front: { palettes: [['Violet', '#7a5cff'], ['Flamingo', '#f0568f'], ['Aqua', '#14b8c4'], ['Amber', '#f29a1f']], fit: { size: 76, width: 350, height: 160, lh: 1, k: 0.6 }, photo: 'A rounded portrait on the card', tones: ['dark', 'light'] } },
  { id: 'big-date', category: 'universal', name: 'Big Date', note: 'The day itself, printed huge', fits: ['all'], moods: ['bold', 'modern', 'minimal'], keywords: /save the date|countdown|deadline|one day|day one/i,
    preset: { ...own, accent: '#ff5a36', tone: 'light' },
    front: { palettes: [['Flame', '#ff5a36'], ['Electric blue', '#2563eb'], ['Emerald', '#0f8f63'], ['Fuchsia', '#c0269c'], ['Ink', '#22252b']], fit: { size: 64, width: 460, height: 140, lh: 0.98, k: 0.56 }, photo: 'A wide print under the date', tones: ['light', 'dark'] } },
  // ---- Technology & Professional ----
  { id: 'terminal', category: 'technology', name: 'Terminal', note: 'A command line that prints your invitation', fits: ['conference', 'seminar', 'corporate', 'community'], moods: ['modern', 'professional', 'bold'], keywords: /\bdev|code|coding|hack|engineer|software|linux|open.?source|python|javascript|rust|golang|api|devops/i,
    preset: { ...own, accent: '#3ddc84', tone: 'dark' },
    front: { palettes: [['Phosphor', '#3ddc84'], ['Amber', '#ffb547'], ['Ice', '#6cc7ff'], ['Rose', '#ff6b9a']], fit: { size: 62, width: 430, height: 190, lh: 1.08, k: 0.6 }, photo: 'An image preview inside the window', tones: ['dark'] } },
  { id: 'circuit', category: 'technology', name: 'Circuit Board', note: 'Copper traces leading to your event', fits: ['conference', 'seminar', 'corporate', 'community'], moods: ['bold', 'modern', 'professional'], keywords: /hardware|robot|iot|electronic|maker|arduino|chip|semiconductor|embedded|drone/i,
    preset: { ...own, accent: '#e6b24c', tone: 'dark' },
    front: { palettes: [['Gold', '#e6b24c'], ['Copper', '#e07b4b'], ['Signal green', '#5be38c'], ['Laser blue', '#4cc2ff']], fit: { size: 64, width: 400, height: 190, lh: 1.02, k: 0.7 }, photo: 'Mounted on the board like a component', tones: ['dark'] } },
  { id: 'blueprint', category: 'technology', name: 'Blueprint', note: 'A technical drawing with a title block', fits: ['conference', 'seminar', 'corporate', 'community'], moods: ['professional', 'minimal', 'modern'], keywords: /architect|build|engineer|construction|product|ux|workshop|design sprint|plan|infrastructure/i,
    preset: { ...own, accent: '#1f5fae', tone: 'dark' },
    front: { palettes: [['Blueprint', '#1f5fae'], ['Indigo', '#3b3f9e'], ['Teal', '#176b74'], ['Graphite', '#3a4352']], fit: { size: 62, width: 440, height: 170, lh: 1.04, k: 0.64 }, photo: 'In a framed detail with crop marks', tones: ['dark'] } },
  { id: 'keynote', category: 'technology', name: 'Keynote', note: 'A clean stage slide with a signal line', fits: ['conference', 'seminar', 'corporate', 'community'], moods: ['professional', 'modern', 'minimal'], keywords: /keynote|summit|talks?\b|conference|launch|demo day|pitch|webinar|panel|town hall|product/i,
    preset: { ...own, accent: '#5b6cff', tone: 'dark' },
    front: { palettes: [['Indigo', '#5b6cff'], ['Coral', '#ff6b4a'], ['Mint', '#22c39a'], ['Sky', '#2fa8ff'], ['Mono', '#8a8f98']], fit: { size: 78, width: 460, height: 210, lh: 1, k: 0.56 }, photo: 'A rounded stage screen', tones: ['dark', 'light'] } },
  { id: 'pressed-botanical', category: 'wedding', name: 'Pressed Botanical', note: 'Fern and wildflowers pressed onto deckled paper', fits: ['wedding', 'anniversary', 'dinner', 'religious'], moods: ['romantic', 'elegant', 'traditional'], keywords: /garden|botanic|rustic|outdoor|vow renewal|bridal shower|tea party/i,
    preset: { ...own, accent: '#b5657a', tone: 'light' },
    front: { palettes: [['Rose', '#b5657a'], ['Marigold', '#c98a2b'], ['Lavender', '#7d6aa6'], ['Coral', '#d06a4f'], ['Sky', '#4f7fae']], fit: { size: 84, width: 348, height: 190, lh: 1, k: 0.42 }, photo: 'An oval cameo above your names', tones: ['light', 'dark'] } },
  { id: 'deco-fan', category: 'wedding', name: 'Deco Fan', note: 'Gilded fan rays inside a stepped frame', fits: ['wedding', 'anniversary', 'dinner', 'corporate', 'party'], moods: ['elegant', 'bold', 'romantic'], keywords: /gala|roaring|twenties|1920|deco|cocktail|black.?tie|soir[eé]e|new year/i,
    preset: { ...own, accent: '#b8924a', tone: 'dark' },
    front: { palettes: [['Gold', '#b8924a'], ['Emerald', '#2f8f6a'], ['Sapphire', '#4a6fc0'], ['Rose gold', '#c27a6e'], ['Silver', '#a7adb8']], fit: { size: 62, width: 320, height: 150, lh: 1.08, k: 0.74 }, photo: 'Under the fan', tones: ['dark', 'light'] } },
  { id: 'lace-medallion', category: 'wedding', name: 'Lace Medallion', note: 'Script names inside a cut-paper doily', fits: ['wedding', 'anniversary', 'religious', 'birthday'], moods: ['romantic', 'traditional', 'elegant'], keywords: /lace|vintage|engagement|bridal|tea|christening|dedication|naming/i,
    preset: { ...own, accent: '#b0566d', tone: 'light' },
    front: { palettes: [['Blush', '#b0566d'], ['Sage', '#6f8a6a'], ['Dusty blue', '#5d7a9c'], ['Mauve', '#8c5f84'], ['Gold', '#a8823c']], fit: { size: 80, width: 292, height: 150, lh: 1.05, k: 0.4 }, photo: 'In the centre of the lace', tones: ['light'] } },
  { id: 'starlit', category: 'wedding', name: 'Starlit', note: 'A night sky, a crescent moon and two joined stars', fits: ['wedding', 'anniversary', 'dinner', 'party', 'religious'], moods: ['romantic', 'elegant', 'minimal'], keywords: /night|star|moon|evening|celestial|ramadan|eid|iftar|vigil|countdown/i,
    preset: { ...own, accent: '#2c3f7a', tone: 'dark' },
    front: { palettes: [['Midnight', '#2c3f7a'], ['Aubergine', '#5a2f6a'], ['Teal', '#1f5e66'], ['Ink', '#1b1f2e'], ['Wine', '#6a2a3a']], fit: { size: 88, width: 400, height: 170, lh: 1, k: 0.42 }, photo: 'Where the moon rises', tones: ['dark'] } },
  { id: 'icing-drip', category: 'birthday', name: 'Icing Drip', note: 'Dripping icing, sprinkles and a chunky name', fits: ['birthday', 'party', 'social', 'religious'], moods: ['fun', 'bold'], keywords: /cake|sweet|candy|dessert|kids|baby|shower|sprinkle|bake/i,
    preset: { ...own, accent: '#e2557f', tone: 'light' },
    front: { palettes: [['Strawberry', '#e2557f'], ['Chocolate', '#7a4a32'], ['Mint', '#2fae8f'], ['Blueberry', '#4f62c9'], ['Lemon', '#e0a91f']], fit: { size: 84, width: 400, height: 180, lh: 1.04, k: 0.64 }, photo: 'A round photo under the icing', tones: ['light', 'dark'] } },
  { id: 'mirror-ball', category: 'birthday', name: 'Mirror Ball', note: 'A disco ball scattering beams of light', fits: ['birthday', 'party', 'social', 'dinner'], moods: ['fun', 'bold', 'modern'], keywords: /disco|dance|club|night|groove|70s|party|glam|after.?party|thirty|forty|fifty/i,
    preset: { ...own, accent: '#b04fe0', tone: 'dark' },
    front: { palettes: [['Violet', '#b04fe0'], ['Hot pink', '#ff3d8b'], ['Electric blue', '#3d7bff'], ['Gold', '#e6b23c'], ['Silver', '#9ea4b5']], fit: { size: 66, width: 440, height: 150, lh: 1.02, k: 0.88 }, photo: 'In place of the mirror ball', tones: ['dark', 'light'] } },
  { id: 'pixel-party', category: 'birthday', name: 'Pixel Party', note: 'Pixel hearts, stars and a high-score name', fits: ['birthday', 'party', 'social', 'community', 'conference'], moods: ['fun', 'bold'], keywords: /game|gaming|arcade|retro|pixel|kids|teen|lan|esports|play/i,
    preset: { ...own, accent: '#4f6bff', tone: 'dark' },
    front: { palettes: [['Arcade blue', '#4f6bff'], ['Cherry', '#e23b4e'], ['Lime', '#4caf3a'], ['Purple', '#8a4fff'], ['Orange', '#ff8a1f']], fit: { size: 76, width: 420, height: 160, lh: 1.02, k: 0.74 }, photo: 'A square sprite frame', tones: ['dark', 'light'] } },
  { id: 'adire-indigo', category: 'heritage', name: 'Adire Indigo', note: 'Resist-dye squares around a plain panel', fits: ['wedding', 'religious', 'community', 'birthday', 'anniversary', 'dinner'], moods: ['traditional', 'bold', 'elegant'], keywords: /adire|indigo|tradition|cultur|heritage|introduction|engagement|naming|festival|family|ankara|owambe|homecoming/i,
    preset: { ...own, accent: '#23356b', tone: 'light' },
    front: { palettes: [['Indigo', '#23356b'], ['Deep teal', '#17525a'], ['Kola brown', '#5e3a22'], ['Plum', '#4c2a55'], ['Ink', '#1c2230']], fit: { size: 68, width: 340, height: 140, lh: 1.04, k: 0.56 }, photo: 'Across the top of the panel', tones: ['light'] } },
  { id: 'coral-beads', category: 'heritage', name: 'Coral Beads', note: 'Draped strands of coral and a gold clasp', fits: ['wedding', 'religious', 'community', 'anniversary', 'birthday', 'dinner'], moods: ['traditional', 'elegant', 'romantic'], keywords: /coral|beads|royal|chief|coronation|traditional wedding|engagement|igba|introduction|edo|benin|crown|title/i,
    preset: { ...own, accent: '#c2452d', tone: 'light' },
    front: { palettes: [['Coral', '#c2452d'], ['Carnelian', '#a8321e'], ['Jade', '#2f7d62'], ['Amber', '#c27a1e'], ['Garnet', '#7e1f34']], fit: { size: 70, width: 380, height: 150, lh: 1.06, k: 0.66 }, photo: 'As the pendant', tones: ['light', 'dark'] } },
  { id: 'cap-toss', category: 'graduation', name: 'Cap Toss', note: 'Mortarboards thrown high against a clear sky', fits: ['graduation', 'party', 'social', 'seminar'], moods: ['fun', 'bold', 'modern'], keywords: /graduat|convocation|class of|matric|send.?forth|commencement|prom|finally done|degree/i,
    preset: { ...own, accent: '#e0a526', tone: 'light' },
    front: { palettes: [['Gold', '#e0a526'], ['Crimson', '#c2333f'], ['Green', '#2e9a5a'], ['Royal blue', '#2f5fd0'], ['Purple', '#7a3fc0']], fit: { size: 66, width: 452, height: 150, lh: 0.98, k: 0.82 }, photo: 'A wide photo above the caps', tones: ['light', 'dark'] } },
  { id: 'yearbook', category: 'graduation', name: 'Yearbook', note: 'Ruled paper, a taped snapshot and doodles', fits: ['graduation', 'birthday', 'social', 'community', 'party'], moods: ['fun', 'modern', 'minimal'], keywords: /reunion|yearbook|alumni|class of|school|college|send.?forth|throwback|memor|old students/i,
    preset: { ...own, accent: '#2f6fd0', tone: 'light' },
    front: { palettes: [['Ballpoint', '#2f6fd0'], ['Red pen', '#d0433a'], ['Highlighter', '#2fae6a'], ['Purple ink', '#7a4fc0'], ['Pencil', '#5b6470']], fit: { size: 96, width: 380, height: 180, lh: 0.95, k: 0.38 }, photo: 'Taped in as a snapshot', tones: ['light'] } },
  { id: 'orbit', category: 'technology', name: 'Orbit', note: 'Planets on elliptical orbits around your launch', fits: ['conference', 'seminar', 'corporate', 'community', 'party'], moods: ['modern', 'professional', 'bold'], keywords: /launch|orbit|space|hackathon|startup|demo|summit|devfest|ai\b|innovation|product|tech/i,
    preset: { ...own, accent: '#ff7a3d', tone: 'dark' },
    front: { palettes: [['Ignition', '#ff7a3d'], ['Signal', '#3dd6ff'], ['Nova', '#b36bff'], ['Lime', '#9be15d'], ['Solar', '#ffc53d']], fit: { size: 68, width: 444, height: 140, lh: 1, k: 0.58 }, photo: 'At the centre of the orbits', tones: ['dark', 'light'] } },
  { id: 'minimalist', category: 'universal', name: 'Minimalist', note: 'Quiet type and generous space', fits: ['all'], moods: ['minimal', 'modern', 'elegant'], preset: { accent: '#96702e', font: 'classic', layout: 'centered', imagery: 'motif', tone: 'light' } },
  { id: 'floral', category: 'wedding', name: 'Floral', note: 'Painted roses and soft paper', fits: ['wedding', 'anniversary', 'birthday', 'dinner', 'social'], moods: ['romantic', 'elegant', 'traditional'], keywords: /garden|bridal|\btea\b|mother|shower/i, preset: { accent: '#a0566a', font: 'classic', layout: 'centered', imagery: 'motif', tone: 'light' } },
  { id: 'atelier', category: 'wedding', name: 'Atelier', note: 'Art deco fans in navy and gold leaf', fits: ['wedding', 'anniversary', 'dinner', 'corporate', 'conference'], moods: ['elegant', 'romantic'], keywords: /gala|award|deco|gatsby|cocktail/i, preset: { accent: '#96702e', font: 'editorial', layout: 'centered', imagery: 'motif', tone: 'dark' } },
  { id: 'summit', category: 'technology', name: 'Summit', note: 'Confident type for professional events', fits: ['conference', 'seminar', 'corporate', 'community'], moods: ['professional', 'modern'], keywords: /summit|tech|product|conference|meetup/i, preset: { accent: '#1f3a5f', font: 'modern', layout: 'left', imagery: 'geometric', tone: 'light' } },
  { id: 'laurel', category: 'graduation', name: 'Laurel', note: 'A sealed certificate for milestones', fits: ['graduation', 'anniversary', 'corporate', 'seminar'], moods: ['traditional', 'professional', 'elegant'], keywords: /graduat|convocation|award|honou?r|induction|class of|matric/i, preset: { accent: '#96702e', font: 'classic', layout: 'centered', imagery: 'motif', tone: 'light' } },
  { id: 'sanctuary', category: 'heritage', name: 'Sanctuary', note: 'A calm arch for services and blessings', fits: ['religious', 'wedding', 'community', 'dinner'], moods: ['traditional', 'minimal', 'elegant'], keywords: /church|service|thanksgiving|prayer|dedication|christening|baptism|worship|blessing|memorial/i, preset: { accent: '#96702e', font: 'classic', layout: 'centered', imagery: 'motif', tone: 'light' } },
  { id: 'confetti', category: 'birthday', name: 'Confetti', note: 'Balloons, bunting and bright paper', fits: ['birthday', 'party', 'social', 'graduation'], moods: ['fun'], keywords: /party|birthday|kids|baby|shower/i, preset: { accent: '#c8503a', font: 'script', layout: 'centered', imagery: 'confetti', tone: 'light' } },
  { id: 'artwork', category: 'universal', name: 'Your own artwork', note: 'Upload a finished flyer or invitation', fits: [], moods: [], own: true, preset: { ...own, accent: '#96702e', tone: 'light' },
    front: { palettes: [], fit: { size: 64, width: 440, height: 220, lh: 1.04, k: 0.5 }, photo: 'Shown whole, never cropped', tones: ['light', 'dark'] } },
  { id: 'blank', category: 'universal', name: 'Start blank', note: 'A plain card you style yourself', fits: ['all'], moods: ['minimal'], preset: { accent: '#26303f', font: 'modern', layout: 'centered', imagery: 'none', tone: 'light' } },
  // The original wedding dashboard's designs, open to every event (see originalDesigns.js).
  ...ORIGINAL_DESIGNS,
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
    // Original designs suit most occasions, so they add a little less, and most for weddings.
    if (template.fits.includes(event.type)) { score += template.original ? (['wedding', 'anniversary'].includes(event.type) ? 2.6 : 1) : 3; reasons.push('Suits this kind of event') }
    else if (template.fits.includes('all')) score += 1
    if (template.wantsPhoto && hasPhoto) { score += 3; reasons.push('Uses your photo') }
    return { template, score, reason: reasons[0] || '' }
  }).sort((a, b) => b.score - a.score)
    // Three originals at most among the suggestions; the rest wait in their own shelf and in All.
    .map((item, _, list) => (item.template.original && list.filter(other => other.template.original).indexOf(item) >= 3 ? { ...item, score: item.score - 20, reason: '' } : item))
    .sort((a, b) => b.score - a.score)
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
