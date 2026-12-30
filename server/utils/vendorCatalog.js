// Vendor marketplace catalogue (Milestone 4). Categories, default services and
// verification checklists are adapted from the recovered vendor branch
// (codex-vendor-marketplace), made event-neutral. Prices are server-authoritative.
const CATEGORIES = {
  venue: { label: "Venues", services: ["Event halls", "Outdoor spaces", "Inspection visits"] },
  photography_video: { label: "Photography and video", services: ["Photography", "Videography", "Drone coverage", "Photo booth"] },
  catering: { label: "Catering", services: ["Buffet", "Small chops", "Drinks service", "Cocktails"] },
  cakes_desserts: { label: "Cakes and desserts", services: ["Celebration cakes", "Dessert tables", "Cupcakes"] },
  decor: { label: "Decor and flowers", services: ["Event decor", "Floral design", "Stage styling", "Lighting"] },
  beauty: { label: "Beauty and makeup", services: ["Makeup", "Hair styling", "Gele tying", "Trial sessions"] },
  fashion: { label: "Fashion and tailoring", services: ["Bespoke outfits", "Rentals", "Aso ebi", "Alterations"] },
  planning: { label: "Planning and coordination", services: ["Full planning", "Day-of coordination", "Vendor management"] },
  music_entertainment: { label: "Music and entertainment", services: ["DJ", "Live band", "Dancers", "Sound and PA"] },
  mc_hosts: { label: "MCs and hosts", services: ["Master of ceremonies", "Hype man", "Bilingual hosting"] },
  rentals: { label: "Rentals", services: ["Chairs and tables", "Canopies", "Tableware", "Generators"] },
  stationery: { label: "Stationery and printing", services: ["Printed invitations", "Programmes", "Signage", "Souvenirs"] },
  transport: { label: "Transport", services: ["Guest shuttles", "Wedding cars", "Logistics"] },
  other: { label: "Other services", services: ["Event services"] },
};
const CATEGORY_KEYS = Object.keys(CATEGORIES);

// Shown to reviewers as a checklist; ticking every item marks the vendor verified.
const VERIFICATION_CHECKS = {
  venue: ["Venue ownership or manager authorisation", "Address proof", "Recent venue photos"],
  photography_video: ["Original portfolio samples", "Business or identity proof", "Active website or social profile"],
  catering: ["Food handling or business proof", "Original catering photos", "Menu or package proof"],
  decor: ["Original setup portfolio", "Business or identity proof", "Recent client or event proof"],
  beauty: ["Original makeup or hair portfolio", "Business or identity proof", "Active social profile"],
  fashion: ["Shop or studio proof", "Original catalogue photos", "Business or identity proof"],
  planning: ["Business or identity proof", "Past coordination proof", "Client reference"],
  other: ["Business or identity proof", "Original work samples", "Active website or social profile"],
};
const checksFor = (category) => (VERIFICATION_CHECKS[category] || VERIFICATION_CHECKS.other)
  .map((label) => ({ key: label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""), label }));

const REPORT_REASONS = { fake_listing: "Fake or misleading listing", wrong_photos: "Photos are not theirs", scam_pricing: "Scam or suspicious payment request",
  bad_contact: "Contact details do not work", inappropriate: "Inappropriate content", other: "Something else" };
const SEVERE_REASONS = new Set(["fake_listing", "scam_pricing", "inappropriate"]);

// Approved commercial terms: ₦3,000 per month to be listed publicly; a one-time
// 30-day free listing for the first 50 approved vendors. Each payment buys one
// period; nothing renews or charges automatically.
const LISTING_PRICE_NGN = 3000;
const LISTING_PERIOD_DAYS = 30;
const TRIAL_DAYS = 30;
const TRIAL_SLOTS = 50;
const TRIAL_PROGRAM_KEY = "vendor_listing_trial_v1";
const LISTING_PRICING_VERSION = "vendor-listing-2026-12";

const LIMITS = { portfolio: 12, packages: 10, packageIncludes: 8, services: 15, serviceAreas: 10, categories: 3 };

module.exports = { CATEGORIES, CATEGORY_KEYS, checksFor, REPORT_REASONS, SEVERE_REASONS, LISTING_PRICE_NGN, LISTING_PERIOD_DAYS, TRIAL_DAYS,
  TRIAL_SLOTS, TRIAL_PROGRAM_KEY, LISTING_PRICING_VERSION, LIMITS };
