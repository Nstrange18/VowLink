const mongoose = require("mongoose");

// Where Paystack pays a couple's online gifts: one Paystack subaccount per VowLink account,
// reused by all of its events. Only the subaccount code and what the couple needs to
// recognise the account are kept; the full account number stays with Paystack.
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  // Test and live subaccounts are separate in Paystack; one made with a test key never works live.
  mode: { type: String, enum: ["test", "live"], required: true },
  subaccountCode: { type: String, required: true, match: /^ACCT_[A-Za-z0-9]+$/ },
  bankCode: { type: String, required: true, maxlength: 20 },
  bankName: { type: String, required: true, maxlength: 120 },
  accountName: { type: String, required: true, maxlength: 160 },
  last4: { type: String, required: true, match: /^\d{4}$/ },
  // Paystack holds the first payout to a new or changed account until someone verifies it in
  // the Paystack dashboard. This copies Paystack's is_verified; nothing here can set it.
  verified: { type: Boolean, default: false },
  verificationCheckedAt: { type: Date },
  changes: { type: [new mongoose.Schema({
    at: { type: Date, required: true },
    bankName: { type: String, maxlength: 120 },
    last4: { type: String, match: /^\d{4}$/ },
  }, { _id: false, strict: "throw" })], default: [] },
}, { timestamps: true, strict: "throw" });
schema.index({ userId: 1, mode: 1 }, { unique: true });
module.exports = mongoose.model("PayoutAccount", schema);
