const mongoose = require("mongoose");

// One Paystack checkout for one event. The reference is unique and the
// workspace is immutable, so a payment can never be associated with a second
// event. Legacy account purchases are untouched (they live on User).
const schema = new mongoose.Schema({
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "EventWorkspace", required: true, immutable: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  tier: { type: String, enum: ["free", "plus", "pro"], required: true, immutable: true },
  amountKobo: { type: Number, required: true, min: 1, immutable: true },
  // No default: Mongoose re-applies defaults on load, which conflicts with immutable under strict:throw.
  currency: { type: String, enum: ["NGN"], required: true, immutable: true },
  pricingVersion: { type: String, required: true, immutable: true },
  reference: { type: String, required: true, unique: true, immutable: true },
  email: { type: String, required: true, lowercase: true, immutable: true },
  // initialized -> success | failed | rejected | duplicate
  status: { type: String, enum: ["initialized", "success", "failed", "rejected", "duplicate"], default: "initialized" },
  providerStatus: { type: String, default: "" },
  providerTransactionId: { type: String },
  paidAt: { type: Date },
  // What the customer actually paid. Above amountKobo only by a Paystack-reported, customer-paid fee.
  paidAmountKobo: { type: Number },
  customerFeeKobo: { type: Number },
  activatedVia: { type: String, enum: ["verify", "webhook"] },
  failureReason: { type: String, default: "" },
  lastCheckedAt: { type: Date },
}, { timestamps: true, strict: "throw" });
schema.index({ workspaceId: 1, createdAt: -1 });
module.exports = mongoose.model("EventPurchase", schema);
