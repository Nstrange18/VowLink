const mongoose = require("mongoose");

// A message from a member of the public (or a signed-in organizer) to a listed
// vendor. Delivered inside the vendor workspace only; VowLink sends no email.
const vendorInquirySchema = new mongoose.Schema({
  profileId: { type: mongoose.Schema.Types.ObjectId, ref: "VendorProfile", required: true, index: true },
  vendorUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  fromUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 },
  phone: { type: String, default: "", trim: true, maxlength: 20 },
  eventType: { type: String, default: "", trim: true, maxlength: 60 },
  eventDate: { type: String, default: "" }, // YYYY-MM-DD, optional
  guests: { type: Number, min: 0, max: 100000, default: null },
  packageName: { type: String, default: "", trim: true, maxlength: 80 },
  message: { type: String, required: true, trim: true, maxlength: 2000 },
  status: { type: String, enum: ["new", "read", "archived"], default: "new" },
  senderHash: { type: String, default: "" }, // hashed IP for rate limiting and abuse review
}, { timestamps: true });
vendorInquirySchema.index({ vendorUserId: 1, createdAt: -1 });

module.exports = mongoose.model("VendorInquiry", vendorInquirySchema);
