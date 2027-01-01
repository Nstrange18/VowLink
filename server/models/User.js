const mongoose = require("mongoose");

const { FAQ_LIMITS } = require("../utils/weddingSite");
const faqItemSchema = new mongoose.Schema({
  question: { type: String, required: true, trim: true, maxlength: FAQ_LIMITS.question },
  answer: { type: String, required: true, trim: true, maxlength: FAQ_LIMITS.answer },
}, { _id: false });
const weddingSiteSchema = new mongoose.Schema({
  faq: {
    enabled: { type: Boolean, default: false },
    items: { type: [faqItemSchema], default: [], validate: {
      validator: (items) => items.length <= FAQ_LIMITS.items,
      message: "Wedding FAQ supports up to 10 items.",
    } },
  },
}, { _id: false });

// Identity-only accounts omit both fields. Legacy wedding saves retain their
// existing required-name validation, including settings edits that blank a name.
function legacyWeddingNamesRequired() {
  return this.partner1Name !== undefined || this.partner2Name !== undefined;
}

const userSchema = new mongoose.Schema(
  {
    accountMode: { type: String, enum: ["events"], default: undefined, immutable: true },
    displayName: { type: String, trim: true, maxlength: 160, required: function () { return this.accountMode === "events"; } },
    phone: { type: String, trim: true, maxlength: 32, default: undefined },
    eventWriteRevision: { type: Number, default: 0, select: false },
    // Optional: existing accounts need neither a workspace nor a backfill.
    defaultWorkspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "EventWorkspace", default: undefined, select: false },
    workspaceMigration: { type: new mongoose.Schema({
      version: { type: Number, enum: [1], required: true },
      state: { type: String, enum: ["legacy"], required: true },
      revision: { type: Number, min: 0, required: true },
    }, { _id: false, versionKey: false, strict: "throw" }), default: undefined, select: false },
    weddingSite: { type: weddingSiteSchema, default: undefined },
    // Legacy wedding projection only. /signup retains its explicit name validation in Phase 1.
    // Identity-only accounts may omit these; wedding setup validates its own details.
    partner1Name: { type: String, required: legacyWeddingNamesRequired, trim: true },
    partner2Name: { type: String, required: legacyWeddingNamesRequired, trim: true },
    couplePhone: { type: String, trim: true, default: "" },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: { type: String, required: true },
    weddingDate: { type: Date, default: null },
    weddingTime: { type: String, default: "18:00" }, // HH:MM format
    rsvpDeadline: { type: Date, default: null },
    venue: { type: String, trim: true, default: "" },
    venueName: { type: String, trim: true, default: "" },
    receptionLocation: { type: String, trim: true, default: "" },
    receptionName: { type: String, trim: true, default: "" },
    weddingColors: { type: [String], default: [] },
    dressCode: { type: String, trim: true, default: "" }, // e.g. "Black Tie", "Smart Casual"
    plusOnePolicy: {
      type: String,
      enum: ["invitation_only", "plus_one_allowed"],
      default: "invitation_only",
      trim: true,
    },
    kidsAllowed: { type: Boolean, default: true },
    tier: {
      type: String,
      enum: ["unpaid", "free", "plus", "pro"],
      default: "unpaid",
      trim: true,
    },
    galleryPhotos: {
      type: [String],
      default: [],
    },
    // Slideshow of Memories settings (shared Gallery & Memories, December 2026). Absent means
    // the section as it always looked: visible, "Love Story / Our Gallery", slideshow.
    gallerySettings: {
      type: new mongoose.Schema({
        hidden: { type: Boolean },
        heading: { type: String, trim: true, maxlength: 60 },
        subheading: { type: String, trim: true, maxlength: 120 },
        layout: { type: String, enum: ["slideshow", "grid", "masonry"] },
      }, { _id: false }),
      default: undefined,
    },
    // Gallery photos this couple uploaded through the optimized gallery route (December 2026).
    // A new photo can join galleryPhotos only from this list, so nobody can add, and then
    // delete, a file that belongs to someone else. Never sent to the browser.
    galleryUploads: {
      type: [new mongoose.Schema({ url: { type: String, maxlength: 1000 }, storageId: { type: String, maxlength: 500 }, createdAt: { type: Date } }, { _id: false })],
      default: undefined,
      select: false,
    },
    // Couple photo, card background and music files this couple uploaded (Settings). A media
    // address can be saved only if it is one of these, a built-in asset or the value it already
    // had; the storage id comes from here, never from a request.
    // Postpone or cancel (December 2026, utils/weddingLifecycle.js). Blank means active.
    weddingLifecycle: {
      status: { type: String, enum: ["active", "postponed", "cancelled"] },
      note: { type: String, trim: true, maxlength: 500 },
      dateToBeAnnounced: Boolean,
      previousDate: Date,
      cancelledAt: Date,
      statusChangedAt: Date,
    },
    // Wedding wishes moderation (December 2026). Off by default, so wishes show as before.
    wishSettings: {
      requireApproval: { type: Boolean, default: false },
    },
    mediaUploads: {
      type: [new mongoose.Schema({ url: { type: String, required: true, maxlength: 1000 }, storageId: { type: String, required: true, maxlength: 500 },
        kind: { type: String, enum: ["image", "audio"], required: true }, purpose: { type: String, enum: ["couplePhoto", "cardBackground", "music"], required: true }, createdAt: Date }, { _id: false })],
      default: undefined,
      select: false,
    },
    // Guest page options (December 2026). Absent means the page exactly as it was: Classic keeps
    // default ornament colours, venue text without the map picker and the "Powered by VowLink"
    // card mark; Plus and Pro keep their colours and maps with no footer. New couples start with
    // their colours, maps and the "Made with VowLink" footer; anyone can adopt them in Settings.
    guestPage: {
      type: new mongoose.Schema({
        colours: { type: Boolean },
        directions: { type: Boolean },
        footer: { type: String, enum: ["shown", "hidden"] },
      }, { _id: false }),
      default: undefined,
    },
    // Optional captions, matched to galleryPhotos by URL so reordering keeps them.
    galleryCaptions: {
      type: [new mongoose.Schema({ url: { type: String, maxlength: 1000 }, caption: { type: String, trim: true, maxlength: 140 } }, { _id: false })],
      default: undefined,
    },
    cardTheme: {
      type: String,
      default: "floral",
      trim: true,
    },
    customCardBg: {
      type: String,
      default: "",
    },
    pageBgTemplate: {
      type: String,
      default: "",
    },
    defaultGuestTheme: {
      type: String,
      enum: ["dark", "light", "system"],
      default: "dark",
      trim: true,
    },
    customTextColor: {
      type: String,
      default: "#1A2E4A",
      trim: true,
    },
    customTextColors: {
      title: { type: String, default: "" },
      subtitle: { type: String, default: "" },
      coupleNames: { type: String, default: "" },
      greeting: { type: String, default: "" },
      message: { type: String, default: "" },
      details: { type: String, default: "" },
      reception: { type: String, default: "" },
      colors: { type: String, default: "" },
    },
    userHasCustomTextColor: {
      type: Boolean,
      default: false,
    },
    customFontFamily: {
      type: String,
      default: "classic",
      trim: true,
    },
    customVerticalOffset: {
      type: Number,
      default: 0,
    },
    customTextSize: {
      type: Number,
      default: 1.0,
    },
    customTextSizeTitle: {
      type: Number,
      default: 1.0,
    },
    customTextSizeSubtitle: {
      type: Number,
      default: 1.0,
    },
    customTextSizeCoupleNames: {
      type: Number,
      default: 1.0,
    },
    customTextSizeGreeting: {
      type: Number,
      default: 1.0,
    },
    customTextSizeMessage: {
      type: Number,
      default: 1.0,
    },
    customTextSizeDetails: {
      type: Number,
      default: 1.0,
    },
    customTextSizeReception: {
      type: Number,
      default: 1.0,
    },
    customTextSizeColors: {
      type: Number,
      default: 1.0,
    },
    customTextBoldness: {
      type: String,
      default: "normal",
      enum: ["normal", "medium", "bold"],
    },
    couplePhotoUrl: {
      type: String,
      default: "",
    },
    customShareMessage: {
      type: String,
      default: "",
      trim: true,
    },
    checkInPinHash: {
      type: String,
      default: "",
    },
    checkInPinUpdatedAt: {
      type: Date,
    },
    coupleOverlayOpacity: {
      type: Number,
      default: 0.45,
    },
    musicUrl: {
      type: String,
      default: "",
      trim: true,
    },
    // A design from the shared VowLink library (the 40 designs). Absent means the original
    // wedding card above (cardTheme, customCardBg and fine-tuning), so invitations made before
    // December 2026 keep their look until the couple chooses a library design.
    inviteDesign: {
      type: new mongoose.Schema({
        template: { type: String, required: true, maxlength: 60 },
        accent: { type: String, match: /^#[0-9a-f]{6}$/i, required: true },
        font: { type: String, enum: ["classic", "modern", "editorial", "script", "signature"], default: "signature" },
        tone: { type: String, enum: ["light", "dark"], default: "light" },
        opening: { type: String, enum: ["classic", "modern", "digital", "direct"], default: "classic" },
        photo: { type: new mongoose.Schema({ url: { type: String, required: true, maxlength: 500 }, storageId: { type: String, required: true, maxlength: 500 }, updatedAt: { type: Date, required: true } }, { _id: false }), default: undefined },
        updatedAt: { type: Date },
      }, { _id: false }),
      default: undefined,
    },
    // How plan limits are counted. Absent: the original rule (invitation links), kept for every
    // plan bought before unified limits launched. "people": the unified rule, for accounts whose
    // first plan was bought on or after the launch date (UNIFIED_PLAN_LIMITS_FROM).
    planLimitModel: { type: String, enum: ["people"], default: undefined },
    shortlistedVenues: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Venue",
      },
    ],
    role: {
      type: String,
      enum: ["user", "admin"],
      default: "user",
    },
    customTextAlign: {
      type: String,
      enum: ["left", "center", "right"],
      default: "center",
    },
    userHasCustomAlignment: {
      type: Boolean,
      default: false,
    },
    customHorizontalOffset: {
      type: Number,
      default: 0,
    },
    smartLayoutEnabled: {
      type: Boolean,
      default: true,
    },
    registryEnabled: {
      type: Boolean,
      default: false,
    },
    registryBankName: {
      type: String,
      default: "",
      trim: true,
    },
    registryAccountName: {
      type: String,
      default: "",
      trim: true,
    },
    registryAccountNumber: {
      type: String,
      default: "",
      trim: true,
    },
    // Online cash gifts through Paystack checkout (December 2026). On only with a payout account.
    registryOnlineGifts: { type: Boolean, default: false },
    registryNotes: {
      type: String,
      default: "",
      trim: true,
    },
    honeymoonFundTarget: {
      type: Number,
      default: 0,
    },
    honeymoonFundCurrent: {
      type: Number,
      default: 0,
    },
    weddingEmailSent: {
      type: Boolean,
      default: false,
    },
    // Set while one server is sending the wedding-day email, so a second server skips it.
    weddingEmailClaimedAt: {
      type: Date,
      default: null,
    },
    timeline: [
      {
        time: { type: String, required: true },
        title: { type: String, required: true },
        description: { type: String, default: "" },
        icon: { type: String, default: "ring" },
        // December 2026: optional end time and overnight flags (utils/weddingTimeline.js).
        endTime: { type: String },
        nextDay: { type: Boolean },
        endsNextDay: { type: Boolean },
      }
    ],
    // AI text generation credit tracking (lifetime usage per plan)
    aiCreditsUsed: {
      type: Number,
      default: 0,
    },
    // AI image generation credit tracking and saved images
    aiImageCreditsUsed: {
      type: Number,
      default: 0,
    },
    aiGeneratedImages: [
      {
        imageUrl: { type: String, required: true },
        cloudinaryPublicId: { type: String, default: "" },
        prompt: { type: String, default: "" },
        stylePreset: { type: String, default: "" },
        colors: { type: String, default: "" },
        mood: { type: String, default: "" },
        floralPreference: { type: String, default: "" },
        culturalInfluence: { type: String, default: "" },
        createdAt: { type: Date, default: Date.now },
        usedAsBackground: { type: Boolean, default: false },
      },
    ],
    // WhatsApp Cloud API send tracking (lifetime usage per wedding workspace).
    whatsappCloudIncludedSends: {
      type: Number,
      default: 100,
      min: 0,
    },
    whatsappCloudExtraSends: {
      type: Number,
      default: 0,
      min: 0,
    },
    whatsappCloudSendsUsed: {
      type: Number,
      default: 0,
      min: 0,
    },
    // Purchased credits spent by event One-Sends. Kept apart so events never use the
    // original wedding Pro plan's complimentary sends (see utils/whatsappCredits.js).
    whatsappEventSendsUsed: {
      type: Number,
      default: 0,
      min: 0,
    },
    resetPasswordToken: { type: String, default: null },
    resetPasswordExpires: { type: Date, default: null },
    // When this person answered the "new VowLink" welcome (see utils/welcomeTour.js).
    welcomeSeenAt: { type: Date },
    // Platform administration (Milestone 5). Only Super Admins can change these,
    // through /api/admin, or the grant-admin-role script; no account route writes them.
    adminRoles: { type: [{ type: String, enum: ["super_admin", "moderator", "finance", "support"] }], default: undefined },
    accountStatus: {
      type: new mongoose.Schema({
        state: { type: String, enum: ["active", "suspended"], default: "active" },
        reason: { type: String, default: "", maxlength: 500 },
        changedAt: { type: Date },
        changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      }, { _id: false }),
      default: undefined,
    },
    notificationPrefs: {
      type: new mongoose.Schema({
        vendorInquiries: { type: Boolean, default: true },
        listingReminders: { type: Boolean, default: true },
        vendorReview: { type: Boolean, default: true },
        adminAlerts: { type: Boolean, default: true },
      }, { _id: false }),
      default: undefined,
    },

  },
  { timestamps: true },
);

module.exports = mongoose.model("User", userSchema);
