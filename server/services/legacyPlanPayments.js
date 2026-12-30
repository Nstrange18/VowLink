// Applies a verified Paystack payment to an original wedding account's plan.
// planPaymentMatches (utils/planPricing.js) has already checked the amount, the signed
// quote, the account and the plan. This decides what the payment may grant, records it
// once, and only ever moves the plan upwards. Nothing here charges or refunds.
const User = require("../models/User");
const LegacyPlanPurchase = require("../models/LegacyPlanPurchase");
const { PRICING_VERSION } = require("../utils/planPricing");
const { splitCharge } = require("../utils/paystackAmount");
const { modelForFirstPurchase } = require("../utils/legacyPlanLimits");

const baseKobo = (transaction) => { const charge = splitCharge(transaction); return charge.status === "invalid" ? transaction.amount : charge.baseKobo; };
const RANK = Object.freeze({ unpaid: 0, free: 1, plus: 2, pro: 3 });

// Pure decision, tested on its own.
function decide({ current = "unpaid", kind, fromTier, tier }) {
  const have = RANK[current] ?? 0;
  if (kind === "upgrade") {
    if (current === fromTier) return { grant: tier, status: "applied" };
    if (have < RANK[fromTier]) return { grant: null, status: "needs_review", reason: "base_plan_not_held" };
    if (have >= RANK[tier]) return { grant: null, status: "needs_review", reason: "already_held" };
    // Moved up part of the way meanwhile: the difference paid covers the rest.
    return { grant: tier, status: "needs_review", reason: "paid_from_lower_plan" };
  }
  if (have >= RANK[tier]) return { grant: null, status: "needs_review", reason: "already_held" };
  return { grant: tier, status: "applied" };
}

// A payment recorded but never finished (the server stopped in between) is completed from
// what was recorded. The plan only moves from the one held when the payment was verified,
// so finishing it twice, or after a later change, cannot grant anything extra.
const INTERRUPTED_AFTER_MS = 2 * 60 * 1000;
async function resumeInterrupted(record, user) {
  const decision = decide({ current: record.tierBefore, kind: record.kind, fromTier: record.fromTier, tier: record.tier });
  let updated = user, status = decision.status, reason = decision.reason || "";
  if (decision.grant) {
    const model = RANK[record.tierBefore] === 0 && !user.planLimitModel ? modelForFirstPurchase(record.paidAt) : undefined;
    const held = record.tierBefore === "unpaid" ? { $in: [null, "unpaid"] } : record.tierBefore;
    updated = await User.findOneAndUpdate({ _id: user._id, tier: held }, { $set: { tier: decision.grant, ...(model ? { planLimitModel: model } : {}) } }, { new: true });
    if (!updated) {
      updated = await User.findById(user._id);
      // Already on the paid plan: the grant itself had finished before the interruption.
      if (updated?.tier !== decision.grant) { status = "needs_review"; reason = "plan_changed_during_payment"; }
    }
  }
  await LegacyPlanPurchase.updateOne({ _id: record._id, status: "pending" }, { $set: { status, reviewReason: reason, tierAfter: updated?.tier || record.tierBefore } });
  return { outcome: status, reason, user: updated };
}

async function applyLegacyPlanPayment({ user, transaction, tier, via }) {
  const metadata = transaction.metadata || {};
  const kind = metadata.kind === "upgrade" ? "upgrade" : "first";
  const current = user.tier || "unpaid";
  let record;
  try {
    record = await LegacyPlanPurchase.create({ userId: user._id, reference: transaction.reference, kind, ...(kind === "upgrade" ? { fromTier: metadata.fromTier } : {}),
      tier, tierBefore: current, amountKobo: baseKobo(transaction), paidAmountKobo: transaction.amount,
      pricingVersion: metadata.pricingVersion || PRICING_VERSION, verifiedVia: via, paidAt: transaction.paid_at ? new Date(transaction.paid_at) : new Date() });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const existing = await LegacyPlanPurchase.findOne({ reference: transaction.reference }).lean();
    if (!existing || String(existing.userId) !== String(user._id)) throw Object.assign(new Error("This payment reference has already been used."), { statusCode: 409 });
    if (existing.status === "pending") {
      if (Date.now() - new Date(existing.createdAt).getTime() >= INTERRUPTED_AFTER_MS) return resumeInterrupted(existing, user);
      // Being applied right now, or just interrupted. A failed webhook makes Paystack try again later.
      if (via === "webhook") throw Object.assign(new Error("This payment is still being applied."), { statusCode: 503 });
    }
    return { outcome: "already_recorded", status: existing.status, reason: existing.reviewReason, user: await User.findById(user._id) };
  }
  const decision = decide({ current, kind, fromTier: metadata.fromTier, tier });
  let updated = user, status = decision.status, reason = decision.reason || "";
  if (decision.grant) {
    // Conditional on the plan the decision was made from, so a concurrent change cannot be overwritten.
    // A first plan bought on or after the unified-limits launch counts people (D3). Plans
    // bought before, and upgrades of them, keep the rule they were bought under.
    const model = RANK[current] === 0 && !user.planLimitModel ? modelForFirstPurchase(record.paidAt) : undefined;
    updated = await User.findOneAndUpdate({ _id: user._id, tier: user.tier ?? { $in: [null, "unpaid"] } }, { $set: { tier: decision.grant, ...(model ? { planLimitModel: model } : {}) } }, { new: true });
    if (!updated) { updated = await User.findById(user._id); status = "needs_review"; reason = "plan_changed_during_payment"; }
  }
  await LegacyPlanPurchase.updateOne({ _id: record._id }, { $set: { status, reviewReason: reason, tierAfter: updated?.tier || current } });
  return { outcome: status, reason, user: updated };
}

module.exports = { applyLegacyPlanPayment, decide };
