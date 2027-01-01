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
  // Set only when true. A moment belongs to the event date unless the organizer says it
  // starts after midnight (nextDay) or starts that day and runs past midnight (endsNextDay).
  nextDay: { type: Boolean },
  endsNextDay: { type: Boolean },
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
  caption: { type: String, trim: true, maxlength: 140, default: "" },
}, strict);
// Gallery & Memories: the same section the original wedding calls its Slideshow of Memories.
const GALLERY_LAYOUTS = Object.freeze(["slideshow", "grid", "masonry"]);
const GALLERY_TEXT = Object.freeze({ heading: 60, subheading: 120, caption: 140 });
const gallerySchema = new mongoose.Schema({
  photos: { type: [photoSchema], default: [], validate: { validator: (photos) => photos.length <= GALLERY_MAX_PHOTOS, message: `Gallery supports up to ${GALLERY_MAX_PHOTOS} photos.` } },
  // Guests see the section only while it is visible and has photos.
  hidden: { type: Boolean },
  heading: { type: String, trim: true, maxlength: GALLERY_TEXT.heading },
  subheading: { type: String, trim: true, maxlength: GALLERY_TEXT.subheading },
  layout: { type: String, enum: GALLERY_LAYOUTS },
}, { _id: false, ...strict });
// Headings guests see until the organizer writes their own.
const GALLERY_HEADINGS = Object.freeze({ wedding: "Our Memories", anniversary: "Our Memories", birthday: "Through the Years", conference: "Event Highlights",
  corporate: "Event Highlights", graduation: "Moments to Remember", religious: "Moments of Grace", dinner: "Evening Highlights", party: "Party Highlights", social: "Highlights" });
const galleryHeading = (type) => GALLERY_HEADINGS[type] || "Gallery";

// Guest-facing gift instructions (bank transfer details and a note). With online gifts on,
// guests pay through Paystack checkout instead, Paystack pays the couple directly, and the
// bank details are no longer shown to guests (services/giftPayments.js).
const giftsSchema = new mongoose.Schema({
  enabled: { type: Boolean, default: false },
  // Set only through the online gifts switch, which needs a payout account first.
  online: { type: Boolean },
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
const startOf = (item) => `${item.nextDay ? 1 : 0}${item.startTime}`;
// Stable, so moments that start together keep the organizer's order.
const byStart = (items) => [...items].sort((a, b) => startOf(a) < startOf(b) ? -1 : startOf(a) > startOf(b) ? 1 : 0);
// Whole-list replacement, always stored in time order.
function parseSchedule(items) {
  if (!Array.isArray(items) || items.length > SCHEDULE_LIMITS.items) throw fail(`A schedule supports up to ${SCHEDULE_LIMITS.items} items.`);
  return byStart(items.map((item) => {
    if (!isObject(item) || Object.keys(item).some((key) => !["title", "startTime", "endTime", "nextDay", "endsNextDay", "location", "description"].includes(key)) || [item.nextDay, item.endsNextDay].some((flag) => flag !== undefined && typeof flag !== "boolean")) throw fail("Unexpected schedule fields.");
    if (typeof item.title !== "string" || !item.title.trim() || item.title.trim().length > SCHEDULE_LIMITS.title) throw fail("Each schedule item needs a title of up to 120 characters.");
    if (typeof item.startTime !== "string" || !TIME.test(item.startTime)) throw fail("Each schedule item needs a start time.");
    const endTime = item.endTime === undefined || item.endTime === null || item.endTime === "" ? undefined : item.endTime;
    if (endTime !== undefined && (typeof endTime !== "string" || !TIME.test(endTime))) throw fail("Check the schedule end time.");
    const title = item.title.trim(), nextDay = item.nextDay === true, endsNextDay = Boolean(endTime) && item.endsNextDay === true;
    if (endsNextDay && nextDay) throw fail(`"${title}" already starts after midnight, so it cannot also end the next day.`);
    if (endTime && endTime === item.startTime) throw fail(`"${title}" starts and ends at the same time. Change the end time or leave it empty.`);
    if (endTime && !endsNextDay && endTime < item.startTime) throw fail(`"${title}" ends before it starts. Correct the times, or mark it as ending the next day.`);
    if (endsNextDay && endTime > item.startTime) throw fail(`"${title}" would last more than 24 hours. Correct the end time.`);
    return { title, startTime: item.startTime, ...(endTime ? { endTime } : {}), ...(nextDay ? { nextDay } : {}), ...(endsNextDay ? { endsNextDay } : {}),
      location: optionalText(item.location, SCHEDULE_LIMITS.location, "schedule location"),
      description: optionalText(item.description, SCHEDULE_LIMITS.description, "schedule description") };
  }));
}
// online: whether online gifts are on for this event, so a section can rely on them alone.
function parseGifts(value, { online = false } = {}) {
  if (!isObject(value) || Object.keys(value).some((key) => !["enabled", "note", "bankName", "accountName", "accountNumber"].includes(key)) || typeof value.enabled !== "boolean") throw fail("Check the gift details.");
  const gifts = { enabled: value.enabled, note: optionalText(value.note, 1000, "gift note"), bankName: optionalText(value.bankName, 120, "bank name"),
    accountName: optionalText(value.accountName, 160, "account name"), accountNumber: optionalText(value.accountNumber, 20, "account number") };
  if (gifts.accountNumber && !/^[0-9 -]{6,20}$/.test(gifts.accountNumber)) throw fail("Account numbers may contain digits, spaces and dashes only.");
  if ([gifts.bankName, gifts.accountName, gifts.accountNumber].some(Boolean) && ![gifts.bankName, gifts.accountName, gifts.accountNumber].every(Boolean)) throw fail("Enter the bank name, account name and account number together, or leave all three empty.");
  if (gifts.enabled && !online && !gifts.note && !gifts.accountNumber) throw fail("Add a gift note or bank details before showing gifts.");
  return gifts;
}
// Schedules saved before these rules can hold an end before its start, or a 1:00 AM moment
// listed after a 10:00 PM one. Clear late-night cases are read as the next day. Any other
// impossible end is flagged for the organizer and never shown to guests.
function scheduleForOrganizer(items = []) {
  let evening = false;
  return byStart(items.map(({ title, startTime, endTime, nextDay, endsNextDay, location, description }) => {
    const late = Boolean(nextDay) || (evening && startTime < "06:00");
    if (startTime >= "18:00") evening = true;
    const over = Boolean(endTime) && !late && (Boolean(endsNextDay) || (startTime >= "18:00" && endTime <= "06:00"));
    const wrong = Boolean(endTime) && (over ? endTime >= startTime : endTime <= startTime);
    return { title, startTime, ...(endTime ? { endTime } : {}), ...(late ? { nextDay: true } : {}), ...(over ? { endsNextDay: true } : {}),
      ...(wrong ? { endInvalid: true } : {}), location: location || "", description: description || "" };
  }));
}
const schedulePublic = (items = []) => scheduleForOrganizer(items).map(({ endInvalid, ...item }) => {
  if (endInvalid) { delete item.endTime; delete item.endsNextDay; }
  return item;
});
module.exports = { GALLERY_LAYOUTS, GALLERY_TEXT, GALLERY_HEADINGS, galleryHeading, SCHEDULE_LIMITS, scheduleItemSchema, faqSchema, wishesSchema, gallerySchema, giftsSchema, parseSchedule, parseGifts, scheduleForOrganizer, schedulePublic };
