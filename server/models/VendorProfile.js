const mongoose = require("mongoose");
const { CATEGORY_KEYS } = require("../utils/vendorCatalog");

// One vendor workspace per VowLink account (Milestone 4). The vendor signs in
// with their normal account; there is no separate vendor login or password.
// Expiry, cancellation and suspension only change visibility: the profile,
// portfolio and inquiries are always kept.
const image = new mongoose.Schema({ url: { type: String, required: true }, storageId: { type: String, required: true },
  caption: { type: String, default: "", maxlength: 140 } }, { _id: true, timestamps: true });
const pkg = new mongoose.Schema({ name: { type: String, required: true, trim: true, maxlength: 80 }, priceNgn: { type: Number, min: 0, max: 100000000, default: null },
  description: { type: String, default: "", trim: true, maxlength: 400 }, includes: { type: [{ type: String, trim: true, maxlength: 80 }], default: [] } }, { _id: true });
const activity = new mongoose.Schema({ at: { type: Date, default: Date.now }, by: { type: String, enum: ["vendor", "admin", "system"], required: true },
  action: { type: String, required: true }, note: { type: String, default: "", maxlength: 600 } }, { _id: false });

const vendorProfileSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 80 },
  revision: { type: Number, default: 0 },
  status: { type: String, enum: ["draft", "pending_review", "changes_requested", "approved", "rejected", "suspended"], default: "draft", index: true },
  businessName: { type: String, default: "", trim: true, maxlength: 120 },
  tagline: { type: String, default: "", trim: true, maxlength: 140 },
  description: { type: String, default: "", trim: true, maxlength: 2000 },
  categories: { type: [{ type: String, enum: CATEGORY_KEYS }], default: [] },
  services: { type: [{ type: String, trim: true, maxlength: 60 }], default: [] },
  primaryCity: { type: String, default: "", trim: true, maxlength: 80 },
  serviceAreas: { type: [{ type: String, trim: true, maxlength: 80 }], default: [] },
  priceFromNgn: { type: Number, min: 0, max: 100000000, default: null },
  contacts: {
    publicEmail: { type: String, default: "", trim: true, lowercase: true, maxlength: 160 },
    phone: { type: String, default: "", maxlength: 20 },
    whatsapp: { type: String, default: "", maxlength: 20 },
    website: { type: String, default: "", maxlength: 200 },
  },
  socials: {
    instagram: { type: String, default: "", maxlength: 60 }, facebook: { type: String, default: "", maxlength: 80 },
    tiktok: { type: String, default: "", maxlength: 60 }, x: { type: String, default: "", maxlength: 60 },
  },
  logo: { type: image, default: null },
  cover: { type: image, default: null },
  portfolio: { type: [image], default: [] },
  packages: { type: [pkg], default: [] },
  verification: {
    note: { type: String, default: "", trim: true, maxlength: 1000 }, // vendor's note to reviewers (never public)
    checks: { type: [{ key: String, label: String, verified: Boolean, _id: false }], default: [] },
    verifiedAt: { type: Date, default: null },
  },
  review: { note: { type: String, default: "", maxlength: 1000 }, submittedAt: Date, reviewedAt: Date, approvedAt: Date },
  // Listing time. visibleUntil = the later of the trial end and the paid period end.
  listing: {
    trialSlot: { type: Number, default: null }, trialOfferedAt: Date, trialAuthorizedAt: Date, trialEndsAt: Date,
    paidThrough: Date, visibleUntil: { type: Date, default: null }, pausedAt: { type: Date, default: null },
  },
  moderationHold: { type: Boolean, default: false }, // hidden while serious reports are reviewed
  stats: { views: { type: Number, default: 0 }, inquiries: { type: Number, default: 0 } },
  activity: { type: [activity], default: [] },
}, { timestamps: true });

vendorProfileSchema.index({ status: 1, moderationHold: 1, "listing.pausedAt": 1, "listing.visibleUntil": 1 });
vendorProfileSchema.index({ categories: 1 });

module.exports = mongoose.model("VendorProfile", vendorProfileSchema);
