// The original wedding dashboard's designs, offered to every event from December 2026.
// Each keeps the plan it needs on the original dashboard (free = Classic). The client
// builds the same list from utils/templateLayouts.js; InvitationLibrary.test.jsx checks
// that the two match.
const ORIGINAL_DESIGN_TIERS = Object.freeze(Object.fromEntries([
  ["original-stardust", "pro"],
  ["original-forest", "pro"],
  ["original-floral", "free"],
  ["original-minimalist", "free"],
  ["original-classic-floral", "free"],
  ["original-modern-minimalist", "free"],
  ["original-classic-gallery-orchid-breeze", "free"],
  ["original-classic-gallery-laurel", "free"],
  ["original-classic-gallery-spring-whimsy", "free"],
  ["original-classic-gallery-eucalyptus-arch", "free"],
  ["original-classic-gallery-peach-rose-border", "free"],
  ["original-classic-gallery-pure-gold-accent", "free"],
  ["original-classic-navy-gold-and-cream", "plus"],
  ["original-golden-arch-minimalist", "plus"],
  ["original-emerald-eucalyptus-frame", "plus"],
  ["original-royal-navy-gold-frame", "plus"],
  ["original-royal-navy-lace-accent", "plus"],
  ["original-elegant-purple-and-silver-floral", "plus"],
  ["original-plus-gallery-vintage-damask", "plus"],
  ["original-plus-gallery-gilded-leaves", "plus"],
  ["original-plus-gallery-royal-arch", "plus"],
  ["original-plus-gallery-golden-geometry", "plus"],
  ["original-plus-gallery-midnight-orchids", "plus"],
  ["original-plus-gallery-emerald-eucalyptus", "plus"],
  ["original-plus-gallery-velvet-romance", "plus"],
  ["original-plus-gallery-golden-dust-frame", "plus"],
  ["original-plus-gallery-classic-crest", "plus"],
  ["original-plus-gallery-ivory-ornaments", "plus"],
  ["original-luxe-marble-geometric", "pro"],
  ["original-midnight-black-floral", "pro"],
  ["original-deep-black-rose", "pro"],
  ["original-dark-black-gold-marble", "pro"],
  ["original-burgundy-velvet-filigree", "pro"],
  ["original-royal-emerald-gold-frame", "pro"],
  ["original-blush-pink-and-rose-gold-glitter", "pro"],
  ["original-minimalist-linen-ivory-leaves", "pro"],
  ["original-starry-lavender-gold-dust", "pro"],
  ["original-classic-charcoal-gold-floral", "pro"],
  ["original-pro-gallery-celestial-shimmer", "pro"],
  ["original-pro-gallery-royal-purple-filigree", "pro"],
  ["original-pro-gallery-lux-emerald-marble", "pro"],
  ["original-pro-gallery-platinum-shimmer", "pro"],
  ["original-pro-gallery-gilded-onyx-frame", "pro"],
  ["original-pro-gallery-classic-burgundy-velvet", "pro"],
  ["original-pro-gallery-royal-blue-lace", "pro"],
  ["original-pro-gallery-peach-rose-garden", "pro"],
  ["original-pro-gallery-minimalist-linen-frame", "pro"],
  ["original-pro-gallery-golden-sparkle-frame", "pro"],
]));
const ORIGINAL_DESIGNS = Object.freeze(Object.keys(ORIGINAL_DESIGN_TIERS));
const RANK = Object.freeze({ free: 1, plus: 2, pro: 3 });
// The plan an original design needs, or null for every other design.
const originalTier = (template) => ORIGINAL_DESIGN_TIERS[template] || null;
const tierCovers = (held, needed) => !needed || (RANK[held] || 0) >= RANK[needed];
module.exports = { ORIGINAL_DESIGNS, ORIGINAL_DESIGN_TIERS, originalTier, tierCovers };
