const mongoose = require("mongoose");

// One verified Paystack payment for an original wedding account's plan (first plan or
// upgrade), recorded from 18 Dec 2026. The unique reference makes verification
// idempotent: a repeated verify or webhook returns the recorded outcome and never
// grants twice. Earlier payments are evidenced by Paystack itself (see
// scripts/assess-legacy-plan-alignment.cjs); this ledger never rewrites them.
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true, index: true },
  reference: { type: String, required: true, unique: true, immutable: true },
  kind: { type: String, enum: ["first", "upgrade"], required: true, immutable: true },
  fromTier: { type: String, enum: ["free", "plus", "pro"], immutable: true },
  tier: { type: String, enum: ["free", "plus", "pro"], required: true, immutable: true },
  // The account's plan when the payment was verified, and after it was applied.
  tierBefore: { type: String, enum: ["unpaid", "free", "plus", "pro"], immutable: true },
  tierAfter: { type: String, enum: ["unpaid", "free", "plus", "pro"] },
  amountKobo: { type: Number, required: true, min: 1, immutable: true },
  paidAmountKobo: { type: Number, immutable: true },
  pricingVersion: { type: String, required: true, immutable: true },
  verifiedVia: { type: String, enum: ["verify", "webhook"], required: true, immutable: true },
  // applied: plan granted. needs_review: paid but not (fully) needed; a person decides
  // on any refund in Paystack. No refund is ever issued automatically.
  status: { type: String, enum: ["pending", "applied", "needs_review"], default: "pending" },
  reviewReason: { type: String, enum: ["", "already_held", "base_plan_not_held", "paid_from_lower_plan", "plan_changed_during_payment"], default: "" },
  paidAt: { type: Date },
}, { timestamps: true, strict: "throw" });
module.exports = mongoose.model("LegacyPlanPurchase", schema);
