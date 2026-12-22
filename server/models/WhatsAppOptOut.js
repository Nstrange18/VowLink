const mongoose = require("mongoose");

// Numbers that asked VowLink's WhatsApp number to stop messaging them (for
// example by replying STOP). Stored only as a keyed hash. One-Send skips them
// for every organizer, because the business number is shared.
const schema = new mongoose.Schema({
  phoneHash: { type: String, required: true, unique: true },
  source: { type: String, enum: ["reply", "support"], default: "reply" },
  optedOutAt: { type: Date, default: Date.now },
}, { timestamps: true });
module.exports = mongoose.model("WhatsAppOptOut", schema);
