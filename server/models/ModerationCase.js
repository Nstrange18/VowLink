const mongoose = require("mongoose");

// One case per reported target (vendor, event or account), Milestone 5.
// Reports pile onto the open case; decisions are an append-only history.
const report = new mongoose.Schema({
  reason: { type: String, required: true },
  message: { type: String, default: "", maxlength: 1200 },
  reporterEmail: { type: String, default: "", lowercase: true, trim: true, maxlength: 160 },
  reporterUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  reporterHash: { type: String, default: "" },
  severe: { type: Boolean, default: false },
  at: { type: Date, default: Date.now },
}, { _id: true });
const entry = new mongoose.Schema({
  at: { type: Date, default: Date.now },
  by: { type: String, required: true }, // admin email, "system" or "reporter"
  action: { type: String, required: true },
  note: { type: String, default: "", maxlength: 1000 },
}, { _id: false });

const schema = new mongoose.Schema({
  targetType: { type: String, enum: ["vendor", "event", "account"], required: true },
  targetId: { type: mongoose.Schema.Types.ObjectId, required: true },
  targetLabel: { type: String, default: "", maxlength: 160 },
  category: { type: String, required: true },
  severity: { type: String, enum: ["low", "medium", "high"], default: "low", index: true },
  status: { type: String, enum: ["open", "in_review", "resolved", "dismissed"], default: "open", index: true },
  assigneeId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  assigneeEmail: { type: String, default: "" },
  reports: { type: [report], default: [] },
  history: { type: [entry], default: [] },
  // Set when a temporary automatic hold was applied, and when an admin cleared it.
  autoHoldAt: { type: Date, default: null },
  holdClearedAt: { type: Date, default: null },
  decision: { type: String, default: "" },
  closedAt: { type: Date, default: null },
}, { timestamps: true });
schema.index({ targetType: 1, targetId: 1, status: 1 });
schema.index({ status: 1, severity: 1, updatedAt: -1 });

module.exports = mongoose.model("ModerationCase", schema);
