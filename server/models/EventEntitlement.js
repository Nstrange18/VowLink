const mongoose = require("mongoose");

// Active plan for one event workspace, created only from a verified
// EventPurchase. The unique workspace index means an event is activated once;
// a second paid checkout is recorded as a duplicate for manual review.
const schema = new mongoose.Schema({
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "EventWorkspace", required: true, unique: true, immutable: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  tier: { type: String, enum: ["free", "plus", "pro"], required: true, immutable: true },
  purchaseId: { type: mongoose.Schema.Types.ObjectId, ref: "EventPurchase", required: true, unique: true, immutable: true },
  reference: { type: String, required: true, immutable: true },
  pricingVersion: { type: String, required: true, immutable: true },
  activatedAt: { type: Date, required: true, immutable: true },
}, { timestamps: true, strict: "throw" });
module.exports = mongoose.model("EventEntitlement", schema);
