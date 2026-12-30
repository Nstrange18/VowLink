const mongoose = require("mongoose");

// One confirmed One-Send from an event workspace. The (workspaceId,
// idempotencyKey) pair is unique, so a repeated click, retry or second tab
// returns this batch instead of dispatching again.
const schema = new mongoose.Schema({
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "EventWorkspace", required: true, immutable: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true, index: true },
  idempotencyKey: { type: String, required: true, immutable: true },
  status: { type: String, enum: ["preparing", "processing", "completed", "rejected"], default: "preparing" },
  rejectionReason: { type: String, default: "" },
  requested: { type: Number, default: 0 },
  creditsReserved: { type: Number, default: 0 },
  // Which counter the credits came from: "purchased" since 18 Dec 2026; absent on older
  // batches, whose credits came from the account counter (see utils/whatsappCredits.js).
  creditPool: { type: String, enum: ["purchased"] },
  transport: { type: String, enum: ["simulated", "live", "live_test"], required: true },
  templateName: { type: String, default: "" },
  consentConfirmedAt: { type: Date, required: true },
  heartbeatAt: { type: Date },
  completedAt: { type: Date },
}, { timestamps: true });
schema.index({ workspaceId: 1, idempotencyKey: 1 }, { unique: true });
schema.index({ workspaceId: 1, createdAt: -1 });
module.exports = mongoose.model("WhatsAppEventBatch", schema);
