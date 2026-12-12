const mongoose = require("mongoose");
const Invitation = require("./Invitation");

// Separate collection: legacy wedding counts, credits and check-in queries must
// never discover invitations belonging to a new event workspace.
const schema = Invitation.schema.pick(["userId", "guestName", "slug", "greeting", "customMessage", "allowedGuests", "category", "hasRSVPed", "rsvpRevision"]);
schema.add({
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "EventWorkspace", required: true, immutable: true },
  revokedAt: { type: Date, default: null },
  creationKey: { type: String, required: true, immutable: true, select: false },
  creationFingerprint: { type: String, required: true, immutable: true, select: false },
  // Organizer-entered contact for manual WhatsApp sharing. Never public.
  phoneNumber: { type: String, trim: true, maxlength: 20, default: "" },
  // Organizer-entered email (manual, CSV or registration). Never public.
  email: { type: String, trim: true, lowercase: true, maxlength: 254, default: "" },
  // Free-text grouping for any event: "Speakers", "Bride's side", "Table hosts".
  group: { type: String, trim: true, maxlength: 60, default: "" },
  source: { type: String, enum: ["manual", "import", "registration"], default: "manual" },
  // Manual WhatsApp shares opened by the organizer (no provider send happens).
  whatsappShares: { type: new mongoose.Schema({
    invitationAt: Date, invitationCount: { type: Number, default: 0 },
    reminderAt: Date, reminderCount: { type: Number, default: 0 },
  }, { _id: false }), default: undefined },
  // Latest API One-Send state for this guest (status mirrors WhatsAppEventSend).
  // A guest in an active state cannot be claimed by another batch.
  whatsappCloud: { type: new mongoose.Schema({
    status: { type: String, enum: ["pending", "dispatching", "accepted", "sent", "delivered", "read", "failed", "undelivered", "unknown"] },
    batchId: { type: mongoose.Schema.Types.ObjectId }, sendId: { type: mongoose.Schema.Types.ObjectId }, updatedAt: Date,
  }, { _id: false }), default: undefined },
  // Organizer recorded that this guest does not want WhatsApp messages.
  whatsappOptOutAt: { type: Date, default: null },
  // Entry QR capability for this event only. Legacy /check-in tokens live on
  // Invitation and are never looked up here, so existing QR links are unaffected.
  checkInToken: { type: String },
  checkedIn: { type: Boolean, default: false },
  checkedInAt: { type: Date },
  checkedInVia: { type: String, enum: ["owner", "pin"] },
  checkInHistory: { type: [new mongoose.Schema({
    action: { type: String, enum: ["checked_in", "reset"], required: true },
    at: { type: Date, required: true },
    via: { type: String, enum: ["owner", "pin"], required: true },
  }, { _id: false })], default: [] },
});
schema.set("optimisticConcurrency", true);
schema.index({ workspaceId: 1, creationKey: 1 }, { unique: true });
schema.index({ workspaceId: 1, revokedAt: 1, createdAt: -1 });
// Sparse, not partial: this is how the deployed index already exists. Changing its
// options makes MongoDB refuse it (IndexKeySpecsConflict) and blocks saving guests.
schema.index({ checkInToken: 1 }, { unique: true, sparse: true });
module.exports = mongoose.model("WorkspaceInvitation", schema);
