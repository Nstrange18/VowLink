const mongoose = require("mongoose");

// In-app notifications with a delivery record (Milestone 5). Email delivery is
// only ever logged locally here; no provider is called.
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  audience: { type: String, enum: ["organizer", "vendor", "admin"], required: true },
  kind: { type: String, required: true },
  title: { type: String, required: true, maxlength: 160 },
  body: { type: String, default: "", maxlength: 600 },
  link: { type: String, default: "", maxlength: 300 },
  dedupeKey: { type: String, default: undefined },
  readAt: { type: Date, default: null },
  delivery: {
    inApp: { type: Boolean, default: true },
    email: { type: String, enum: ["not_requested", "skipped_preference", "logged_locally", "sent", "failed"], default: "not_requested" },
  },
}, { timestamps: true });
schema.index({ userId: 1, createdAt: -1 });
schema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: "string" } } });

module.exports = mongoose.model("Notification", schema);
