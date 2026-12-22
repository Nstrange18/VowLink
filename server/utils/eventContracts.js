const mongoose = require("mongoose");
const options = { _id: false, versionKey: false, strict: "throw" };
// Launch catalog is server-owned. Activities (ceremonies, sessions, etc.) are not event types.
// Weddings and birthdays keep their specialised details; every other category,
// including Custom, uses the generic host details so no wedding fields are forced on it.
const EVENT_TYPES = Object.freeze(["wedding", "birthday", "anniversary", "graduation", "corporate", "conference", "seminar",
  "party", "religious", "community", "dinner", "social", "custom"]);
const EVENT_FORMATS = Object.freeze(["physical", "virtual", "hybrid"]);
const detailKey = (type) => (type === "wedding" || type === "birthday" ? type : "host");
const DETAIL_KEYS = Object.freeze(["wedding", "birthday", "host"]);
const name = () => ({ type: String, trim: true, maxlength: 160 });
const sharedEventSchema = new mongoose.Schema({
  title: { type: String, trim: true, maxlength: 200 },
  eventDate: { type: String, validate: {
    validator(value) { return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value; },
    message: "Use a valid calendar date.",
  } },
  // Optional local start time (HH:MM, 24-hour) in the event's own timezone, beside eventDate.
  startTime: { type: String, match: [/^([01]\d|2[0-3]):[0-5]\d$/, "Use a valid start time."] },
  startsAt: Date,
  endsAt: Date,
  rsvpDeadline: Date,
  timezone: { type: String, validate: {
    validator(value) { try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; } },
    message: "Use a valid IANA timezone.",
  } },
  locationName: { type: String, trim: true, maxlength: 200 },
  locationAddress: { type: String, trim: true, maxlength: 500 },
  locationState: { type: String, enum: ["specified", "to_be_announced"] },
  // Physical (default when absent), virtual or hybrid. Online details go to invited guests only.
  format: { type: String, enum: EVENT_FORMATS },
  onlineUrl: { type: String, trim: true, maxlength: 500, validate: {
    validator(value) { return value === "" || /^https:\/\/[^\s<>"]+$/i.test(value); },
    message: "Use a secure https:// link for online attendance.",
  } },
  description: { type: String, trim: true, maxlength: 2000 },
}, options);
sharedEventSchema.pre("validate", function () {
  if (this.startsAt && this.endsAt && this.endsAt < this.startsAt) this.invalidate("endsAt", "Event end must not precede its start.");
  if (this.startsAt && this.rsvpDeadline && this.rsvpDeadline > this.startsAt) this.invalidate("rsvpDeadline", "RSVP deadline must not follow the event start.");
});
const weddingDetailsSchema = new mongoose.Schema({ partner1Name: name(), partner2Name: name() }, options);
// Organizer identity and honoree are deliberately separate; no DOB, age or honoree account is required.
const birthdayDetailsSchema = new mongoose.Schema({ honoreeName: name(), organizerName: name() }, options);
// Every other category: who hosts it, optionally who or what it celebrates, and a
// category name for Custom events.
const hostDetailsSchema = new mongoose.Schema({ hostName: name(), honoreeName: name(),
  customCategory: { type: String, trim: true, maxlength: 60 } }, options);

function validateTypeDetails(document, ready = false) {
  for (const key of DETAIL_KEYS) {
    if (document[key] !== undefined && detailKey(document.type) !== key) document.invalidate(key, `Details do not belong to event type ${document.type}.`);
  }
  if (document.host?.customCategory && document.type !== "custom") document.invalidate("host.customCategory", "Only custom events name their own category.");
  if (!ready) return;
  if (!document.shared?.title) document.invalidate("shared.title", "An event title is required to complete setup.");
  if (!document.shared?.eventDate) document.invalidate("shared.eventDate", "An event date is required.");
  if (!document.shared?.timezone) document.invalidate("shared.timezone", "A timezone is required.");
  const format = document.shared?.format || "physical";
  if (format !== "virtual") {
    if (!["specified", "to_be_announced"].includes(document.shared?.locationState)) document.invalidate("shared.locationState", "Choose a location or To be announced.");
    if (document.shared?.locationState === "specified" && !document.shared?.locationName) document.invalidate("shared.locationName", "A location is required.");
  }
  if (format !== "physical" && !document.shared?.onlineUrl) document.invalidate("shared.onlineUrl", "Add the link guests use to join online.");
  const key = detailKey(document.type);
  const fields = key === "wedding" ? ["partner1Name", "partner2Name"] : key === "birthday" ? ["honoreeName", "organizerName"]
    : ["hostName", ...(document.type === "custom" ? ["customCategory"] : [])];
  for (const field of fields) {
    if (!document[key]?.[field]) document.invalidate(`${key}.${field}`, REQUIRED_DETAIL_MESSAGES[field] || `${field} is required to complete setup.`);
  }
}

const REQUIRED_DETAIL_MESSAGES = {
  partner1Name: "Add the first partner's name.",
  partner2Name: "Add the second partner's name.",
  honoreeName: "Add the name of the person being celebrated.",
  organizerName: "Add the organizer's name.",
  hostName: "Add the host's name.",
  customCategory: "Say what kind of event this is.",
};

// Phase 2 input contracts only: no routes, account creation or automatic event provisioning.
const identityRegistrationSchema = new mongoose.Schema({
  displayName: { ...name(), required: true },
  phone: { type: String, trim: true, maxlength: 32, match: /^(?:|\+?[\d ()-]{7,32})$/ },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254,
    match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  password: { type: String, required: true, minlength: 6 },
}, options);
const eventCreationSchema = new mongoose.Schema({
  type: { type: String, enum: EVENT_TYPES, required: true },
  shared: { type: sharedEventSchema, default: undefined },
  wedding: { type: weddingDetailsSchema, default: undefined },
  birthday: { type: birthdayDetailsSchema, default: undefined },
  host: { type: hostDetailsSchema, default: undefined },
}, options);
eventCreationSchema.pre("validate", function () {
  validateTypeDetails(this);
  if (!this.shared?.title) this.invalidate("shared.title", "An event title is required.");
});
async function validateContract(schema, input) {
  const document = new mongoose.Document(input, schema);
  await document.validate();
  return document.toObject();
}
module.exports = { EVENT_TYPES, EVENT_FORMATS, DETAIL_KEYS, detailKey, sharedEventSchema, weddingDetailsSchema, birthdayDetailsSchema, hostDetailsSchema, validateTypeDetails,
  identityRegistrationSchema, eventCreationSchema,
  validateIdentityRegistration: (input) => validateContract(identityRegistrationSchema, input),
  validateEventCreation: (input) => validateContract(eventCreationSchema, input) };
