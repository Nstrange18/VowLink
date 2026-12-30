const mongoose = require("mongoose");
const { REPORT_REASONS } = require("../utils/vendorCatalog");

const vendorReportSchema = new mongoose.Schema({
  profileId: { type: mongoose.Schema.Types.ObjectId, ref: "VendorProfile", required: true, index: true },
  reason: { type: String, enum: Object.keys(REPORT_REASONS), required: true },
  message: { type: String, required: true, trim: true, maxlength: 1200 },
  reporterEmail: { type: String, default: "", trim: true, lowercase: true, maxlength: 160 },
  reporterUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  reporterHash: { type: String, default: "" },
  status: { type: String, enum: ["open", "resolved", "dismissed"], default: "open", index: true },
  adminNote: { type: String, default: "", maxlength: 1000 },
  reviewedAt: Date,
}, { timestamps: true });

module.exports = mongoose.model("VendorReport", vendorReportSchema);
