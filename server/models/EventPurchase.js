const mongoose = require("mongoose");

// One Paystack checkout for one event. The reference is unique and the
// workspace is immutable, so a payment can never be associated with a second
// event. Legacy account purchases are untouched (they live on User).
const schema = new mongoose.Schema({
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "EventWorkspace", required: true, immutable: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  tier: { type: String, enum: ["free", "plus", "pro"], required: true, immutable: true },
  amountKobo: { type: Number, required: true, min: 1, immutable: true },
  // Absent for a first activation. "upgrade" pays the difference from fromTier to tier.
  kind: { type: String, enum: ["upgrade"], immutable: true },
  fromTier: { type: String, enum: ["free", "plus", "pro"], immutable: true },
  // No default: Mongoose re-applies defaults on load, which conflicts with immutable under strict:throw.
  currency: { type: String, enum: ["NGN"], required: true, immutable: true },
  pricingVersion: { type: String, required: true, immutable: true },
  reference: { type: String, required: true, unique: true, immutable: true },
  email: { type: String, required: true, lowercase: true, immutable: true },
  // initialized -> success | failed | rejected | duplicate
  status: { type: String, enum: ["initialized", "success", "failed", "rejected", "duplicate", "refunded"], default: "initialized" },
  providerStatus: { type: String, default: "" },
  providerTransactionId: { type: String },
  paidAt: { type: Date },
  // What the customer actually paid. Above amountKobo only by a Paystack-reported, customer-paid fee.
  paidAmountKobo: { type: Number },
  customerFeeKobo: { type: Number },
  activatedVia: { type: String, enum: ["verify", "webhook"] },
  failureReason: { type: String, default: "" },
  lastCheckedAt: { type: Date },
  // Admin reconciliation trail for payments that need a human decision (duplicate
  // charges, paid-but-rejected payments, refund requests). Refunds are issued by a
  // person in the Paystack dashboard and only recorded here.
  review: { type: new mongoose.Schema({
    state: { type: String, enum: ["open", "refund_approved", "refunded", "closed_no_refund"], required: true },
    openedAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
    refundReference: { type: String },
    entries: { type: [new mongoose.Schema({
      at: { type: Date, required: true },
      by: { type: String, required: true },
      action: { type: String, enum: ["flagged", "opened", "note", "approve_refund", "record_refund", "close_no_refund"], required: true },
      note: { type: String, maxlength: 1000, default: "" },
    }, { _id: false, strict: "throw" })], default: [] },
  }, { _id: false, strict: "throw" }), default: undefined },
}, { timestamps: true, strict: "throw" });
schema.index({ workspaceId: 1, createdAt: -1 });
schema.index({ "review.state": 1, "review.updatedAt": -1 }, { partialFilterExpression: { "review.state": { $exists: true } } });
module.exports = mongoose.model("EventPurchase", schema);
