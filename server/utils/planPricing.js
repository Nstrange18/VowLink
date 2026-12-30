const crypto = require("node:crypto");
const { matchPrice } = require("./paystackAmount");
// Current prices for new purchases. Never use these to rewrite historical amounts.
const PLAN_PRICES_NGN = Object.freeze({ free: 1500, plus: 2000, pro: 5000 });
const PREVIOUS_SIGNED_PRICES_NGN = Object.freeze({ free: 1500, plus: 2000, pro: 3000 });
const LEGACY_PLAN_PRICES_NGN = Object.freeze({ free: 30000, plus: 68000, pro: 80000 });
const PRICING_VERSION = "2026-11-23-pro-5000";
// Bounded rollout window for old pages/in-flight transactions while frontend
// and backend deploy independently. Provider creation time is authoritative.
const PRICING_CUTOVER_AT = "2026-11-23T20:00:00.000Z";
const retainPurchasedTier = (current, purchased) => {
  const ranks = { unpaid: 0, free: 1, plus: 2, pro: 3 };
  return (ranks[current] || 0) > ranks[purchased] ? current : purchased;
};
// Original wedding upgrades pay only the difference between current plan prices, the
// same rule event plans use: Classic -> Plus 500, Classic -> Pro 3,500, Plus -> Pro 3,000.
// The checkout is signed with the plan it upgrades from, so it can only finish an
// upgrade of an account that still holds that plan.
const UPGRADE_PRICING_VERSION = "2026-12-18-upgrade-difference";
const PAID_RANK = Object.freeze({ free: 1, plus: 2, pro: 3 });
const legacyUpgradeAmountNgn = (fromTier, toTier) => (PAID_RANK[fromTier] && PAID_RANK[toTier] > PAID_RANK[fromTier])
  ? PLAN_PRICES_NGN[toTier] - PLAN_PRICES_NGN[fromTier] : null;
// What an original wedding account pays for a plan: the full price for a first plan,
// the difference for an upgrade, nothing it already holds.
const legacyPlanQuote = (currentTier, tier) => {
  if (!Object.hasOwn(PLAN_PRICES_NGN, tier)) return null;
  if (!PAID_RANK[currentTier]) return { kind: "first", fromTier: null, amountNgn: PLAN_PRICES_NGN[tier], pricingVersion: PRICING_VERSION };
  const difference = legacyUpgradeAmountNgn(currentTier, tier);
  return difference === null ? null : { kind: "upgrade", fromTier: currentTier, amountNgn: difference, pricingVersion: UPGRADE_PRICING_VERSION };
};
const quoteSignature = (secret, { tier, userId, email, reference, amount, pricingVersion = PRICING_VERSION, fromTier }) => crypto.createHmac("sha256", secret)
  .update(JSON.stringify([pricingVersion, tier, String(userId), email.toLowerCase(), reference, "NGN", amount, ...(fromTier ? [fromTier] : [])])).digest("hex");
function planPaymentMatches(transaction, { tier, userId, email, secret }) {
  const metadata = transaction?.metadata;
  if (!transaction || transaction.status !== "success" || transaction.currency !== "NGN" ||
      !Number.isSafeInteger(transaction.amount) || transaction.amount <= 0 || !transaction.reference ||
      metadata?.paymentType !== "couple_upgrade" || metadata.tier !== tier ||
      String(metadata.userId) !== String(userId) || transaction.customer?.email?.toLowerCase() !== email.toLowerCase() ||
      !Object.hasOwn(PLAN_PRICES_NGN, tier)) return false;
  if (metadata.pricingVersion === UPGRADE_PRICING_VERSION) {
    const amount = legacyUpgradeAmountNgn(metadata.fromTier, tier);
    if (metadata.kind !== "upgrade" || amount === null || matchPrice(transaction, amount * 100) !== "match") return false;
    const expected = quoteSignature(secret, { tier, userId, email, reference: transaction.reference, amount: amount * 100, pricingVersion: UPGRADE_PRICING_VERSION, fromTier: metadata.fromTier });
    const signature = metadata.priceSignature;
    return typeof signature === "string" && /^[a-f0-9]{64}$/.test(signature) &&
      crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  }
  if (metadata.pricingVersion !== undefined || metadata.priceSignature !== undefined) {
    // Previously server-initialized checkouts keep their signed price. New
    // initialization only issues the current version and its current amount.
    const prices = metadata.pricingVersion === PRICING_VERSION ? PLAN_PRICES_NGN :
      metadata.pricingVersion === "2026-11-23" ? PREVIOUS_SIGNED_PRICES_NGN : null;
    // The signed price must match; a Paystack-reported customer-paid fee on top is allowed.
    if (!prices || matchPrice(transaction, prices[tier] * 100) !== "match") return false;
    const expected = quoteSignature(secret, { tier, userId, email, reference: transaction.reference, amount: prices[tier] * 100, pricingVersion: metadata.pricingVersion });
    const signature = metadata.priceSignature;
    return typeof signature === "string" && /^[a-f0-9]{64}$/.test(signature) &&
      crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  }
  const created = new Date(transaction.created_at || transaction.createdAt).getTime();
  return Number.isFinite(created) && created < Date.parse(PRICING_CUTOVER_AT) &&
    matchPrice(transaction, LEGACY_PLAN_PRICES_NGN[tier] * 100) === "match";
}

module.exports = { PLAN_PRICES_NGN, LEGACY_PLAN_PRICES_NGN, PRICING_VERSION, UPGRADE_PRICING_VERSION, PRICING_CUTOVER_AT, quoteSignature, planPaymentMatches, retainPurchasedTier, legacyUpgradeAmountNgn, legacyPlanQuote };
