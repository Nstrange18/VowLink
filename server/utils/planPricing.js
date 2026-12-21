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
const quoteSignature = (secret, { tier, userId, email, reference, amount, pricingVersion = PRICING_VERSION }) => crypto.createHmac("sha256", secret)
  .update(JSON.stringify([pricingVersion, tier, String(userId), email.toLowerCase(), reference, "NGN", amount])).digest("hex");
function planPaymentMatches(transaction, { tier, userId, email, secret }) {
  const metadata = transaction?.metadata;
  if (!transaction || transaction.status !== "success" || transaction.currency !== "NGN" ||
      !Number.isSafeInteger(transaction.amount) || transaction.amount <= 0 || !transaction.reference ||
      metadata?.paymentType !== "couple_upgrade" || metadata.tier !== tier ||
      String(metadata.userId) !== String(userId) || transaction.customer?.email?.toLowerCase() !== email.toLowerCase() ||
      !Object.hasOwn(PLAN_PRICES_NGN, tier)) return false;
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

module.exports = { PLAN_PRICES_NGN, LEGACY_PLAN_PRICES_NGN, PRICING_VERSION, PRICING_CUTOVER_AT, quoteSignature, planPaymentMatches, retainPurchasedTier };
