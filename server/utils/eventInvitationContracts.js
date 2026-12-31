const mongoose = require("mongoose");
const { ORIGINAL_DESIGNS } = require("./originalInvitationDesigns");
// Invitation design choices. Templates are presets of these; the client renders
// every combination, so the server only validates membership.
const LIBRARY_TEMPLATES = Object.freeze(["minimalist", "floral", "atelier", "summit", "laurel", "sanctuary", "confetti", "blank",
  "modern-romance", "royal-heritage", "golden-hour", "pop-art", "neon-grid", "corporate-editorial", "heritage-patterns", "photo-story", "artwork",
  "signature-line", "paper-cut", "ticket", "terrazzo", "bauhaus", "postcard", "aurora", "big-date", "terminal", "circuit", "blueprint", "keynote",
  "pressed-botanical", "deco-fan", "lace-medallion", "starlit", "icing-drip", "mirror-ball", "pixel-party", "adire-indigo", "coral-beads", "cap-toss", "yearbook", "orbit"]);
// The original wedding dashboard's designs follow the 40-design library.
const INVITATION_TEMPLATES = Object.freeze([...LIBRARY_TEMPLATES, ...ORIGINAL_DESIGNS]);
// "signature" is the pairing a design was drawn with.
const INVITATION_FONTS = Object.freeze(["classic", "modern", "editorial", "script", "signature"]);
const INVITATION_LAYOUTS = Object.freeze(["centered", "left", "split"]);
const INVITATION_IMAGERY = Object.freeze(["motif", "botanical", "geometric", "confetti", "none"]);
const INVITATION_TONES = Object.freeze(["light", "dark"]);
// An optional feel the organizer picked, used only to order design suggestions.
const INVITATION_MOODS = Object.freeze(["elegant", "modern", "romantic", "fun", "bold", "traditional", "professional", "minimal"]);
const INVITATION_PHOTO_PLACEMENTS = Object.freeze(["banner", "portrait", "backdrop"]);
// How the invitation opens for a guest. Decoration only: every style can be
// skipped, and the invitation never depends on it.
const INVITATION_OPENINGS = Object.freeze(["classic", "modern", "digital", "direct"]);
const OPENING_FOR_TYPE = Object.freeze({ wedding: "classic", anniversary: "classic", religious: "classic", graduation: "classic",
  birthday: "modern", party: "modern", dinner: "modern", social: "modern", corporate: "modern", custom: "modern",
  conference: "digital", seminar: "digital", community: "direct" });
const suggestedOpening = type => OPENING_FOR_TYPE[type] || "direct";
// The organizer's own photograph or artwork. Set only by the upload route;
// storageId stays server-side so a client can never point at another file.
const photoSchema = new mongoose.Schema({
  url: { type: String, required: true, maxlength: 500 },
  storageId: { type: String, required: true, maxlength: 500 },
  updatedAt: { type: Date, required: true },
}, { _id: false, strict: "throw" });
// Optional background music. An uploaded file (checked audio, storageId server-side only)
// or one of the curated public-domain soundtracks. Guests start it themselves.
const musicSchema = new mongoose.Schema({
  source: { type: String, enum: ["upload", "soundtrack"], required: true },
  url: { type: String, required: true, maxlength: 500 },
  storageId: { type: String, maxlength: 500 },
  title: { type: String, trim: true, maxlength: 80, default: "" },
  loop: { type: Boolean, default: true },
  updatedAt: { type: Date, required: true },
}, { _id: false, strict: "throw" });
// Open registration for public events. The slug is issued on first enable and
// kept, so a shared link stays stable across toggles.
const INVITATION_ARTWORK = ["classic", "refreshed"];
// The subtle "Made with VowLink" footer on the guest page. Any paid plan may hide it.
const INVITATION_FOOTERS = Object.freeze(["shown", "hidden"]);
const registrationSchema = new mongoose.Schema({
  enabled: { type: Boolean, default: false },
  slug: { type: String, match: /^[a-f0-9]{24}$/ },
  // Optional cap below the plan limit, in people.
  maxPeople: { type: Number, min: 1, max: 500, default: null },
  // People one registration may bring, including the registrant.
  partyMax: { type: Number, min: 1, max: 10, default: 1 },
}, { _id: false, strict: "throw" });
const GUEST_THEMES = Object.freeze(["dark", "light", "system"]);
const invitationSettingsSchema = new mongoose.Schema({
  template: { type: String, enum: INVITATION_TEMPLATES, default: "minimalist" },
  accent: { type: String, match: /^#[0-9a-f]{6}$/i, default: "#96702e" },
  message: { type: String, trim: true, maxlength: 2000, default: "You are warmly invited to celebrate with us." },
  font: { type: String, enum: INVITATION_FONTS, default: "classic" },
  layout: { type: String, enum: INVITATION_LAYOUTS, default: "centered" },
  imagery: { type: String, enum: INVITATION_IMAGERY, default: "motif" },
  tone: { type: String, enum: INVITATION_TONES, default: "light" },
  mood: { type: String, enum: [...INVITATION_MOODS, null], default: undefined },
  showDescription: { type: Boolean, default: true },
  photo: { type: photoSchema, default: undefined },
  photoPlacement: { type: String, enum: INVITATION_PHOTO_PLACEMENTS, default: "banner" },
  music: { type: musicSchema, default: undefined },
  // No default: blank means "decide from history" (see settings()). Invitations published
  // before the December 2026 artwork refresh keep the classic artwork of the five refreshed designs.
  artwork: { type: String, enum: INVITATION_ARTWORK },
  // No default: blank means the organizer has not chosen yet (see settings()).
  opening: { type: String, enum: INVITATION_OPENINGS },
  // No default: blank means "decide from history" (see settings()), so invitations published
  // before the footer existed keep looking exactly as they did.
  footer: { type: String, enum: INVITATION_FOOTERS },
  // The guests' starting light or dark theme, as on original weddings. No default: blank
  // keeps each guest's own preference, which is how every invitation behaved before.
  // A guest who switches keeps their own choice on that device.
  guestTheme: { type: String, enum: GUEST_THEMES },
  published: { type: Boolean, default: false },
  registration: { type: registrationSchema, default: undefined },
}, { _id: false, strict: "throw" });
// A release gate, not a purchased entitlement. Default closed until commercial
// publication policy is approved. Local synthetic QA explicitly enables it.
const invitationsEnabled = () => process.env.EVENT_WORKSPACE_INVITATIONS_ENABLED === "true";
module.exports = { GUEST_THEMES, invitationSettingsSchema, invitationsEnabled, LIBRARY_TEMPLATES, INVITATION_TEMPLATES, INVITATION_FONTS, INVITATION_LAYOUTS, INVITATION_IMAGERY, INVITATION_TONES, INVITATION_MOODS, INVITATION_PHOTO_PLACEMENTS, INVITATION_OPENINGS, INVITATION_ARTWORK, INVITATION_FOOTERS, suggestedOpening };
