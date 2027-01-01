const mongoose = require("mongoose");

// One guest's online cash gift: one Paystack transaction split at payment time between the
// couple's subaccount (the gift) and VowLink (its 5%). The quote is fixed by the server
// before checkout and never changes. A payment whose numbers do not match is "held" for a
// person to review; it is never shown to the couple as received.
const kobo = { type: Number, min: 0, validate: { validator: Number.isSafeInteger, message: "Amounts are whole kobo." } };
const schema = new mongoose.Schema({
  ownerUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  // "event" for a new event page, "wedding" for the original wedding invitation page.
  kind: { type: String, enum: ["event", "wedding"], required: true, immutable: true },
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "EventWorkspace", immutable: true },
  // The guest link the gift was sent from (event invitation or wedding invitation).
  invitationId: { type: mongoose.Schema.Types.ObjectId, immutable: true },
  mode: { type: String, enum: ["test", "live"], required: true, immutable: true },
  subaccountCode: { type: String, required: true, immutable: true },
  payoutLast4: { type: String, match: /^\d{4}$/, immutable: true },
  reference: { type: String, required: true, unique: true, immutable: true },
  currency: { type: String, enum: ["NGN"], required: true, immutable: true },
  feePercent: { type: Number, required: true, immutable: true },
  giftKobo: { ...kobo, required: true, immutable: true },
  vowlinkFeeKobo: { ...kobo, required: true, immutable: true },
  requestKobo: { ...kobo, required: true, immutable: true },
  quotedPaystackFeeKobo: { ...kobo, required: true, immutable: true },
  quotedTotalKobo: { ...kobo, required: true, immutable: true },
  guestName: { type: String, required: true, trim: true, maxlength: 120, immutable: true },
  guestEmail: { type: String, required: true, lowercase: true, trim: true, maxlength: 254, immutable: true },
  message: { type: String, trim: true, maxlength: 500, default: "", immutable: true },
  hideName: { type: Boolean, default: false, immutable: true },
  // pending -> paid | failed | held; failed -> paid | held (retry on the same checkout); paid -> partly_refunded -> refunded;
  // held -> paid | partly_refunded (approved by an admin) | closed (kept out of totals by an admin) | refunded
  status: { type: String, enum: ["pending", "paid", "failed", "held", "partly_refunded", "refunded", "closed"], default: "pending" },
  providerStatus: { type: String, default: "" },
  providerTransactionId: { type: String },
  channel: { type: String, default: "" },
  paidAt: { type: Date },
  verifiedVia: { type: String, enum: ["verify", "webhook", "status"] },
  // What Paystack reported: the guest's total, its fee, and the split.
  paidAmountKobo: kobo,
  paystackFeeKobo: kobo,
  coupleShareKobo: kobo,
  vowlinkShareKobo: kobo,
  holdReason: { type: String, default: "" },
  // Everything Paystack has refunded to the guest so far, in what the guest paid (fees included).
  refundedKobo: kobo,
  refundedAt: { type: Date },
  lastCheckedAt: { type: Date },
  // Who approved or closed a held gift, when and why. Saved in the same write as the change.
  resolutions: { type: [new mongoose.Schema({
    at: { type: Date, required: true },
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    adminEmail: { type: String, required: true },
    action: { type: String, enum: ["approve", "close"], required: true },
    reason: { type: String, default: "", maxlength: 500 },
    holdReason: { type: String, default: "" },
  }, { _id: false, strict: "throw" })], default: [] },
}, { timestamps: true, strict: "throw" });
schema.index({ ownerUserId: 1, kind: 1, workspaceId: 1, status: 1, paidAt: -1 });
schema.index({ status: 1, paidAt: -1 });
module.exports = mongoose.model("GiftPayment", schema);
