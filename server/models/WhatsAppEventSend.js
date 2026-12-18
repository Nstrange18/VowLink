const mongoose = require("mongoose");

// One recipient in a One-Send batch, and the audit record for its credit.
// creditState moves reserved -> consumed (provider accepted) or
// reserved -> refunded (definite failure), and consumed -> refunded when the
// provider later reports the message undelivered. Each transition is a
// conditional update, so a credit is never refunded or consumed twice.
const STATUSES = ["pending", "dispatching", "accepted", "sent", "delivered", "read", "failed", "undelivered", "unknown", "skipped"];
const schema = new mongoose.Schema({
  batchId: { type: mongoose.Schema.Types.ObjectId, ref: "WhatsAppEventBatch", required: true, immutable: true },
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "EventWorkspace", required: true, immutable: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  guestId: { type: mongoose.Schema.Types.ObjectId, ref: "WorkspaceInvitation", required: true, immutable: true },
  guestName: { type: String, default: "", trim: true },
  phoneHash: { type: String, default: "" },
  phoneLast4: { type: String, default: "" },
  status: { type: String, enum: STATUSES, default: "pending" },
  skipReason: { type: String, enum: ["", "no_phone", "invalid_phone", "opted_out", "already_sent", "not_found"], default: "" },
  messageId: { type: String },
  creditState: { type: String, enum: ["none", "reserved", "consumed", "refunded"], default: "none" },
  creditPool: { type: String, enum: ["purchased"] },
  failureReason: { type: String, default: "" },
  attemptedAt: Date, acceptedAt: Date, sentAt: Date, deliveredAt: Date, readAt: Date, failedAt: Date, creditSettledAt: Date,
}, { timestamps: true });
schema.index({ batchId: 1, guestId: 1 }, { unique: true });
schema.index({ messageId: 1 }, { unique: true, sparse: true });
schema.index({ workspaceId: 1, guestId: 1, createdAt: -1 });
module.exports = mongoose.model("WhatsAppEventSend", schema);
module.exports.STATUSES = STATUSES;
