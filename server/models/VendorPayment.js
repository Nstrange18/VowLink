const mongoose = require("mongoose");

// One Paystack payment for one 30-day public listing period. No card
// authorisation is stored, so VowLink cannot charge a vendor again by itself.
const vendorPaymentSchema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  profileId: { type: mongoose.Schema.Types.ObjectId, ref: "VendorProfile", required: true, index: true },
  email: { type: String, required: true, lowercase: true },
  amountKobo: { type: Number, required: true },
  currency: { type: String, default: "NGN" },
  periodDays: { type: Number, required: true },
  pricingVersion: { type: String, required: true },
  status: { type: String, enum: ["initialized", "success", "failed", "rejected"], default: "initialized", index: true },
  providerStatus: { type: String, default: "" },
  failureReason: { type: String, default: "" },
  paidAt: Date,
  periodStart: Date,
  periodEnd: Date,
  settledVia: { type: String, enum: ["verify", "webhook", ""], default: "" },
}, { timestamps: true });

module.exports = mongoose.model("VendorPayment", vendorPaymentSchema);
