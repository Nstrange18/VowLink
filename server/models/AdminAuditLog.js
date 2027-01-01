const mongoose = require("mongoose");

// Append-only record of every Super Admin change (Milestone 5). Nothing in the
// app updates or deletes these documents.
const schema = new mongoose.Schema({
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  actorEmail: { type: String, required: true },
  action: { type: String, required: true, index: true },
  targetType: { type: String, enum: ["user", "event", "vendor", "case", "payment", "gift", "notification", "platform"], required: true },
  targetId: { type: String, required: true, index: true },
  summary: { type: String, required: true, maxlength: 300 },
  reason: { type: String, default: "", maxlength: 1000 },
  before: { type: mongoose.Schema.Types.Mixed },
  after: { type: mongoose.Schema.Types.Mixed },
}, { timestamps: { createdAt: true, updatedAt: false } });
schema.index({ createdAt: -1 });
schema.index({ targetType: 1, targetId: 1, createdAt: -1 });

module.exports = mongoose.model("AdminAuditLog", schema);
