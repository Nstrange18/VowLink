const mongoose = require("mongoose");
const options = { _id: false, versionKey: false, strict: "throw" };
// Launch catalog is server-owned. Activities (ceremonies, sessions, etc.) are not event types.
const EVENT_TYPES = Object.freeze(["wedding", "birthday"]);
const name = () => ({ type: String, trim: true, maxlength: 160 });
const sharedEventSchema = new mongoose.Schema({
  title: { type: String, trim: true, maxlength: 200 },
  eventDate: { type: String, validate: {
    validator(value) { return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value; },
    message: "Use a valid calendar date.",
  } },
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
}, options);
sharedEventSchema.pre("validate", function () {
  if (this.startsAt && this.endsAt && this.endsAt < this.startsAt) this.invalidate("endsAt", "Event end must not precede its start.");
  if (this.startsAt && this.rsvpDeadline && this.rsvpDeadline > this.startsAt) this.invalidate("rsvpDeadline", "RSVP deadline must not follow the event start.");
});
const weddingDetailsSchema = new mongoose.Schema({ partner1Name: name(), partner2Name: name() }, options);
// Organizer identity and honoree are deliberately separate; no DOB, age or honoree account is required.
const birthdayDetailsSchema = new mongoose.Schema({ honoreeName: name(), organizerName: name() }, options);

function validateTypeDetails(document, ready = false) {
  for (const type of EVENT_TYPES) {
    if (document[type] !== undefined && document.type !== type) document.invalidate(type, `Details do not belong to event type ${document.type}.`);
  }
  if (!ready) return;
  if (!document.shared?.title) document.invalidate("shared.title", "An event title is required to complete setup.");
  if (!document.shared?.eventDate) document.invalidate("shared.eventDate", "An event date is required.");
  if (!document.shared?.timezone) document.invalidate("shared.timezone", "A timezone is required.");
  if (!["specified", "to_be_announced"].includes(document.shared?.locationState)) document.invalidate("shared.locationState", "Choose a location or To be announced.");
  if (document.shared?.locationState === "specified" && !document.shared?.locationName) document.invalidate("shared.locationName", "A location is required.");
  const fields = document.type === "wedding" ? ["partner1Name", "partner2Name"] : ["honoreeName", "organizerName"];
  for (const field of fields) {
    if (!document[document.type]?.[field]) document.invalidate(`${document.type}.${field}`, `${field} is required to complete setup.`);
  }
}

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
module.exports = { EVENT_TYPES, sharedEventSchema, weddingDetailsSchema, birthdayDetailsSchema, validateTypeDetails,
  identityRegistrationSchema, eventCreationSchema,
  validateIdentityRegistration: (input) => validateContract(identityRegistrationSchema, input),
  validateEventCreation: (input) => validateContract(eventCreationSchema, input) };
