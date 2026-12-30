const mongoose = require("mongoose");
const { invitationSettingsSchema } = require("../utils/eventInvitationContracts");
const User = require("./User");
const { WEDDING_FIELDS } = require("../utils/workspaceFields");
const { scheduleItemSchema, faqSchema, wishesSchema, gallerySchema, giftsSchema } = require("../utils/eventContent");
const { EVENT_TYPES, sharedEventSchema, weddingDetailsSchema, birthdayDetailsSchema, hostDetailsSchema, validateTypeDetails } = require("../utils/eventContracts");

// Preserve existing validators/defaults without moving any User fields.
// Embedded documents have no version path: Mongoose transaction rollback must
// not try to restore an undeclared __v under strict: "throw".
const contentSchema = User.schema.pick(WEDDING_FIELDS, { _id: false, versionKey: false, strict: "throw" });
contentSchema.pre("validate", function () {
  for (const field of ["partner1Name", "partner2Name"]) {
    if (!this[field]) this.invalidate(field, "Partner names are required for compatibility wedding signup.");
  }
});
const schema = new mongoose.Schema({
  ownerUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  // Only the compatibility wedding is a default; this is never a permission grant.
  isDefault: { type: Boolean, required: true, default: function () { return this.isNew ? false : undefined; }, immutable: true },
  type: { type: String, enum: EVENT_TYPES, required: true, immutable: true },
  setupState: { type: String, enum: ["draft", "ready"], default: "draft", required: true },
  // Mongoose applies defaults before hydration. Avoid assigning immutable defaults
  // on loaded documents under strict:throw; persisted values remain required.
  dataSource: { type: String, enum: ["workspace", "legacy_user"], default: function () { return this.isNew ? "workspace" : undefined; }, required: true, immutable: true },
  // Explicitly no inherited paid entitlement on a new workspace. Not a balance or payment engine.
  entitlementPolicy: { type: String, enum: ["none", "legacy_account"], default: function () { return this.isNew ? "none" : undefined; }, required: true, immutable: true },
  shared: { type: sharedEventSchema, default: undefined },
  wedding: { type: weddingDetailsSchema, default: undefined },
  birthday: { type: birthdayDetailsSchema, default: undefined },
  host: { type: hostDetailsSchema, default: undefined },
  invitationSettings: { type: invitationSettingsSchema, default: undefined },
  // First time the invitation was published. Never cleared; refund eligibility depends on it.
  firstPublishedAt: { type: Date },
  // Phase 4B guest-facing content. Absent on legacy compatibility records.
  schedule: { type: [scheduleItemSchema], default: undefined },
  faq: { type: faqSchema, default: undefined },
  wishes: { type: wishesSchema, default: undefined },
  gallery: { type: gallerySchema, default: undefined },
  gifts: { type: giftsSchema, default: undefined },
  // Event-specific usher PIN. Never returned by default queries or public payloads.
  checkInPinHash: { type: String, select: false },
  checkInPinUpdatedAt: { type: Date },
  responseRevision: { type: Number, default: 0, select: false },
  // Serializes guest creation so concurrent requests cannot exceed plan limits.
  guestWriteRevision: { type: Number, default: 0, select: false },
  schemaVersion: { type: Number, enum: [1], default: 1, required: true },
  // Internal snapshot for the compatibility signup ONLY. Never render from it.
  content: { type: contentSchema, default: undefined },
  // Super Admin restriction (Milestone 5): hides public pages and blocks publishing until lifted.
  adminRestriction: { type: new mongoose.Schema({
    restricted: { type: Boolean, required: true },
    reason: { type: String, default: "", maxlength: 500 },
    at: { type: Date, required: true },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, // empty for an automatic hold
  }, { _id: false, versionKey: false }), default: undefined },
  // Lifecycle and retention (Milestone 6). The state itself is derived in utils/eventLifecycle.js.
  lifecycle: { type: new mongoose.Schema({
    status: { type: String, enum: ["active", "postponed", "cancelled"], default: "active" },
    statusNote: { type: String, default: "", maxlength: 500 },
    statusChangedAt: Date,
    dateToBeAnnounced: { type: Boolean, default: false },
    previousDate: String,
    cancelledAt: Date,
    archivedAt: Date,
    archivedBy: { type: String, enum: ["system", "owner", "admin"] },
    restoredAt: Date,
    deletionRequestedAt: Date,
    deletionRequestNote: { type: String, default: "", maxlength: 500 },
    guestDataClearedAt: Date,
    mediaClearedAt: Date,
    // Repeat occurrences share a series; each occurrence keeps its own guests and plan.
    seriesId: mongoose.Schema.Types.ObjectId,
    occurrenceOf: mongoose.Schema.Types.ObjectId,
  }, { _id: false, versionKey: false }), default: undefined },
  sourceRevision: { type: Number, min: 0, default: 0, required: true },
  creationKey: { type: String, immutable: true, select: false },
  creationFingerprint: { type: String, immutable: true, select: false },
}, { timestamps: true, strict: "throw", optimisticConcurrency: true });
schema.pre("validate", function () {
  if (this.dataSource === "legacy_user") {
    if (this.type !== "wedding" || !this.isDefault || !this.content || this.entitlementPolicy !== "legacy_account") {
      this.invalidate("dataSource", "Legacy compatibility requires a default wedding snapshot and legacy account policy.");
    }
    if (this.shared !== undefined || this.wedding !== undefined || this.birthday !== undefined || this.host !== undefined || this.setupState !== "draft" ||
        ["schedule", "faq", "wishes", "gallery", "gifts", "checkInPinUpdatedAt"].some((path) => this[path] !== undefined && !(Array.isArray(this[path]) && !this[path].length))) {
      this.invalidate("content", "Legacy wedding setup remains on User; do not mix workspace-owned details.");
    }
  } else {
    if (!this.shared?.title) this.invalidate("shared.title", "An event title is required for a draft.");
    if (this.content !== undefined || this.isDefault || this.entitlementPolicy !== "none") {
      this.invalidate("dataSource", "New events cannot use legacy content, default mapping or paid entitlements.");
    }
    validateTypeDetails(this, this.setupState === "ready");
  }
});
schema.index({ ownerUserId: 1, type: 1 });
schema.index({ ownerUserId: 1, isDefault: 1 }, { unique: true, partialFilterExpression: { isDefault: true } });
schema.index({ ownerUserId: 1, creationKey: 1 }, { unique: true, partialFilterExpression: { creationKey: { $type: "string" } } });
// Public registration links resolve to exactly one event.
schema.index({ "invitationSettings.registration.slug": 1 }, { unique: true, partialFilterExpression: { "invitationSettings.registration.slug": { $type: "string" } } });
module.exports = mongoose.model("EventWorkspace", schema);
