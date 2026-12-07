const mongoose = require("mongoose");
const invitationSettingsSchema = new mongoose.Schema({
  template: { type: String, enum: ["minimalist", "floral"], default: "minimalist" },
  accent: { type: String, match: /^#[0-9a-f]{6}$/i, default: "#96702e" },
  message: { type: String, trim: true, maxlength: 2000, default: "You are warmly invited to celebrate with us." },
  published: { type: Boolean, default: false },
}, { _id: false, strict: "throw" });
// A release gate, not a purchased entitlement. Default closed until commercial
// publication policy is approved. Local synthetic QA explicitly enables it.
const invitationsEnabled = () => process.env.EVENT_WORKSPACE_INVITATIONS_ENABLED === "true";
module.exports = { invitationSettingsSchema, invitationsEnabled };
