// Event plan policy for new Wedding/Birthday workspaces (Phase 4C, locally
// testable; final business approval pending). One purchase activates one
// event. Prices come from planPricing.js, the single price authority shared
// with legacy checkout, so both flows always charge the same amounts.
const { PLAN_PRICES_NGN, PRICING_VERSION } = require("./planPricing");

const EVENT_PLAN_TIERS = Object.freeze(["free", "plus", "pro"]);
const EVENT_PLAN_LIMITS = Object.freeze({
  // "free" is the legacy tier key for the paid Classic plan.
  free: Object.freeze({ label: "Classic", guests: 20, galleryPhotos: 0, checkIn: false, staffCheckIn: false, seating: false }),
  plus: Object.freeze({ label: "Plus", guests: 100, galleryPhotos: 5, checkIn: true, staffCheckIn: false, seating: false }),
  pro: Object.freeze({ label: "Pro", guests: 500, galleryPhotos: 15, checkIn: true, staffCheckIn: true, seating: true }),
});
// Unpaid events can be fully prepared, up to the largest plan's guest list,
// but cannot publish until a plan covering the list is active.
const PREPARATION_GUEST_LIMIT = EVENT_PLAN_LIMITS.pro.guests;
const planFor = (tier) => (tier && EVENT_PLAN_LIMITS[tier]) || null;
const guestLimit = (tier) => planFor(tier)?.guests ?? PREPARATION_GUEST_LIMIT;
const catalog = () => EVENT_PLAN_TIERS.map((tier) => ({ tier, ...EVENT_PLAN_LIMITS[tier], priceNgn: PLAN_PRICES_NGN[tier], amountKobo: PLAN_PRICES_NGN[tier] * 100 }));
module.exports = { EVENT_PLAN_TIERS, EVENT_PLAN_LIMITS, PREPARATION_GUEST_LIMIT, planFor, guestLimit, catalog, PLAN_PRICES_NGN, PRICING_VERSION };
