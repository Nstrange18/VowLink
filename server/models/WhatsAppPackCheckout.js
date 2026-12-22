const mongoose = require("mongoose");

// A WhatsApp send-pack checkout started from an event workspace. Binds the
// Paystack reference to the account, event, pack and server-set price before
// payment, so verification can reject anything that does not match. Credits
// are applied through the existing WhatsAppSendPackPurchase record, whose
// unique reference guarantees they are added exactly once.
const schema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true, immutable: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true, index: true },
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "EventWorkspace", required: true, immutable: true },
  packId: { type: String, required: true, immutable: true },
  sends: { type: Number, required: true, immutable: true },
  amountKobo: { type: Number, required: true, immutable: true },
  email: { type: String, required: true, lowercase: true, trim: true, immutable: true },
  status: { type: String, enum: ["initialized", "success", "failed", "rejected"], default: "initialized" },
  providerStatus: { type: String, default: "" },
  failureReason: { type: String, default: "" },
  paidAt: Date,
}, { timestamps: true });
schema.index({ workspaceId: 1, createdAt: -1 });
module.exports = mongoose.model("WhatsAppPackCheckout", schema);
