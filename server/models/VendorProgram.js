const mongoose = require("mongoose");

// Counters for limited programmes, such as the free listing trial for the
// first 50 approved vendors. Slots are taken with one conditional update.
const vendorProgramSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  granted: { type: Number, default: 0 },
  limit: { type: Number, required: true },
}, { timestamps: true });

module.exports = mongoose.model("VendorProgram", vendorProgramSchema);
