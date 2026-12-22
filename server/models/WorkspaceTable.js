const mongoose = require("mongoose");

// Seating for a new event workspace. Separate from the legacy Table collection
// (which stores free-text names per account) so a wedding's chart never mixes
// with another event. Guests are referenced by their workspace invitation.
const schema = new mongoose.Schema({
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "EventWorkspace", required: true, immutable: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  shape: { type: String, enum: ["circle", "rectangle"], default: "circle" },
  // Same bounds as the legacy seating chart.
  capacity: { type: Number, required: true, min: 2, max: 20 },
  guestIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: "WorkspaceInvitation" }], default: [] },
}, { timestamps: true, strict: "throw", optimisticConcurrency: true });
schema.index({ workspaceId: 1, createdAt: 1 });
schema.index({ workspaceId: 1, guestIds: 1 });
module.exports = mongoose.model("WorkspaceTable", schema);
