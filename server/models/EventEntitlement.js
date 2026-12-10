const mongoose = require("mongoose");

// Active plan for one event workspace, created only from a verified
// EventPurchase. The unique workspace index means an event is activated once;
// a second paid checkout is recorded as a duplicate for manual review.
// The tier can only move upwards, through a verified upgrade purchase.
const schema = new mongoose.Schema({
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "EventWorkspace", required: true, unique: true, immutable: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  // Rises only through a verified upgrade payment; falls back only when an admin records that upgrade's refund (see upgrades).
  tier: { type: String, enum: ["free", "plus", "pro"], required: true },
  purchaseId: { type: mongoose.Schema.Types.ObjectId, ref: "EventPurchase", required: true, unique: true, immutable: true },
  reference: { type: String, required: true, immutable: true },
  pricingVersion: { type: String, required: true, immutable: true },
  activatedAt: { type: Date, required: true, immutable: true },
  // Append-only trail of paid upgrades, and of refunded upgrades (reference "refund:<ref>").
  upgrades: { type: [new mongoose.Schema({
    fromTier: { type: String, enum: ["free", "plus", "pro"], required: true },
    toTier: { type: String, enum: ["free", "plus", "pro"], required: true },
    purchaseId: { type: mongoose.Schema.Types.ObjectId, ref: "EventPurchase", required: true },
    reference: { type: String, required: true },
    pricingVersion: { type: String, required: true },
    at: { type: Date, required: true },
  }, { _id: false, strict: "throw" })], default: undefined },
}, { timestamps: true, strict: "throw" });
module.exports = mongoose.model("EventEntitlement", schema);
