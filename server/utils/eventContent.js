const mongoose = require("mongoose");
const { FAQ_LIMITS } = require("./weddingSite");
const { GALLERY_MAX_PHOTOS } = require("./workspaceFeatures");

// Guest-facing content owned by one EventWorkspace. Kept out of User so a new
// event never reads or writes the legacy wedding's timeline/FAQ/gallery.
const strict = { versionKey: false, strict: "throw" };
const SCHEDULE_LIMITS = Object.freeze({ items: 20, title: 120, location: 200, description: 500 });
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const scheduleItemSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: SCHEDULE_LIMITS.title },
  startTime: { type: String, required: true, match: TIME },
  endTime: { type: String, match: TIME },
  location: { type: String, trim: true, maxlength: SCHEDULE_LIMITS.location, default: "" },
  description: { type: String, trim: true, maxlength: SCHEDULE_LIMITS.description, default: "" },
}, strict);
const faqSchema = new mongoose.Schema({
  enabled: { type: Boolean, default: false },
  items: { type: [new mongoose.Schema({
    question: { type: String, required: true, trim: true, maxlength: FAQ_LIMITS.question },
    answer: { type: String, required: true, trim: true, maxlength: FAQ_LIMITS.answer },
  }, { _id: false, ...strict })], default: [], validate: { validator: (items) => items.length <= FAQ_LIMITS.items, message: "FAQ supports up to 10 items." } },
}, { _id: false, ...strict });
const wishesSchema = new mongoose.Schema({
  enabled: { type: Boolean, default: false },
  // Default to moderation: a wish appears only after the organizer approves it.
  requireApproval: { type: Boolean, default: true },
}, { _id: false, ...strict });
const photoSchema = new mongoose.Schema({
  url: { type: String, required: true, maxlength: 1000 },
  // Storage identifier issued by the server-side upload, never by the client.
  storageId: { type: String, required: true, maxlength: 500 },
  addedAt: { type: Date, default: Date.now },
}, strict);
const gallerySchema = new mongoose.Schema({
  photos: { type: [photoSchema], default: [], validate: { validator: (photos) => photos.length <= GALLERY_MAX_PHOTOS, message: `Gallery supports up to ${GALLERY_MAX_PHOTOS} photos.` } },
}, { _id: false, ...strict });

// Guest-facing gift instructions (bank transfer details and a note). Display
// only: VowLink takes no payment, holds no balance and sends no payout here.
const giftsSchema = new mongoose.Schema({
  enabled: { type: Boolean, default: false },
  note: { type: String, trim: true, maxlength: 1000, default: "" },
  bankName: { type: String, trim: true, maxlength: 120, default: "" },
  accountName: { type: String, trim: true, maxlength: 160, default: "" },
  accountNumber: { type: String, trim: true, maxlength: 20, default: "" },
}, { _id: false, ...strict });
const fail = (message) => Object.assign(new Error(message), { status: 400 });
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const optionalText = (value, maximum, name) => {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string" || value.trim().length > maximum) throw fail(`Check the ${name}.`);
  return value.trim();
};
// Whole-list replacement keeps ordering explicit: array order is display order.
function parseSchedule(items) {
  if (!Array.isArray(items) || items.length > SCHEDULE_LIMITS.items) throw fail(`A schedule supports up to ${SCHEDULE_LIMITS.items} items.`);
  return items.map((item) => {
    if (!isObject(item) || Object.keys(item).some((key) => !["title", "startTime", "endTime", "location", "description"].includes(key))) throw fail("Unexpected schedule fields.");
    if (typeof item.title !== "string" || !item.title.trim() || item.title.trim().length > SCHEDULE_LIMITS.title) throw fail("Each schedule item needs a title of up to 120 characters.");
    if (typeof item.startTime !== "string" || !TIME.test(item.startTime)) throw fail("Each schedule item needs a start time.");
    const endTime = item.endTime === undefined || item.endTime === null || item.endTime === "" ? undefined : item.endTime;
    if (endTime !== undefined && (typeof endTime !== "string" || !TIME.test(endTime))) throw fail("Check the schedule end time.");
    return { title: item.title.trim(), startTime: item.startTime, ...(endTime ? { endTime } : {}),
      location: optionalText(item.location, SCHEDULE_LIMITS.location, "schedule location"),
      description: optionalText(item.description, SCHEDULE_LIMITS.description, "schedule description") };
  });
}
function parseGifts(value) {
  if (!isObject(value) || Object.keys(value).some((key) => !["enabled", "note", "bankName", "accountName", "accountNumber"].includes(key)) || typeof value.enabled !== "boolean") throw fail("Check the gift details.");
  const gifts = { enabled: value.enabled, note: optionalText(value.note, 1000, "gift note"), bankName: optionalText(value.bankName, 120, "bank name"),
    accountName: optionalText(value.accountName, 160, "account name"), accountNumber: optionalText(value.accountNumber, 20, "account number") };
  if (gifts.accountNumber && !/^[0-9 -]{6,20}$/.test(gifts.accountNumber)) throw fail("Account numbers may contain digits, spaces and dashes only.");
  if ([gifts.bankName, gifts.accountName, gifts.accountNumber].some(Boolean) && ![gifts.bankName, gifts.accountName, gifts.accountNumber].every(Boolean)) throw fail("Enter the bank name, account name and account number together, or leave all three empty.");
  if (gifts.enabled && !gifts.note && !gifts.accountNumber) throw fail("Add a gift note or bank details before showing gifts.");
  return gifts;
}
const schedulePublic = (items = []) => items.map(({ title, startTime, endTime, location, description }) =>
  ({ title, startTime, ...(endTime ? { endTime } : {}), location: location || "", description: description || "" }));
module.exports = { SCHEDULE_LIMITS, scheduleItemSchema, faqSchema, wishesSchema, gallerySchema, giftsSchema, parseSchedule, parseGifts, schedulePublic };
