// Legacy wedding projection only. Generic event schemas live in eventContracts.js.
// Existing User wedding reads/writes remain authoritative until an approved cutover.
const WEDDING_FIELDS = Object.freeze([
  "partner1Name", "partner2Name", "couplePhone", "weddingDate", "weddingTime", "rsvpDeadline",
  "venue", "venueName", "receptionLocation", "receptionName", "weddingColors", "dressCode",
  "plusOnePolicy", "kidsAllowed", "galleryPhotos", "gallerySettings", "galleryCaptions", "galleryUploads", "mediaUploads", "wishSettings", "weddingLifecycle", "guestPage", "cardTheme", "customCardBg", "pageBgTemplate",
  "defaultGuestTheme", "customTextColor", "customTextColors", "userHasCustomTextColor",
  "customFontFamily", "customVerticalOffset", "customTextSize", "customTextSizeTitle",
  "customTextSizeSubtitle", "customTextSizeCoupleNames", "customTextSizeGreeting", "customTextSizeMessage",
  "customTextSizeDetails", "customTextSizeReception", "customTextSizeColors", "customTextBoldness",
  "couplePhotoUrl", "customShareMessage", "checkInPinHash", "checkInPinUpdatedAt", "coupleOverlayOpacity",
  "musicUrl", "shortlistedVenues", "customTextAlign", "userHasCustomAlignment", "customHorizontalOffset",
  "smartLayoutEnabled", "registryEnabled", "registryOnlineGifts", "registryBankName", "registryAccountName", "registryAccountNumber",
  "registryNotes", "honeymoonFundTarget", "weddingEmailSent", "timeline", "aiGeneratedImages", "weddingSite", "inviteDesign",
]);
const ACCOUNT_IDENTITY_FIELDS = Object.freeze(["email", "password", "role", "resetPasswordToken", "resetPasswordExpires", "accountMode", "displayName", "phone",
  "adminRoles", "accountStatus", "notificationPrefs"]); // last three: platform administration (Milestone 5)
const ACCOUNT_BILLING_FIELDS = Object.freeze([
  "tier", "honeymoonFundCurrent", "aiCreditsUsed", "aiImageCreditsUsed",
  "whatsappCloudIncludedSends", "whatsappCloudExtraSends", "whatsappCloudSendsUsed", "whatsappEventSendsUsed", "planLimitModel",
]);
// weddingEmailClaimedAt is a send lock for the scheduler, not wedding content, so it is never copied into workspaces.
const ACCOUNT_INTERNAL_FIELDS = Object.freeze(["defaultWorkspaceId", "workspaceMigration", "eventWriteRevision", "weddingEmailClaimedAt", "welcomeSeenAt"]);
function weddingContentFromAccount(account) {
  const source = typeof account.toObject === "function" ? account.toObject() : account;
  return Object.fromEntries(WEDDING_FIELDS.filter((key) => Object.hasOwn(source, key)).map((key) => [key, source[key]]));
}
module.exports = { WEDDING_FIELDS, ACCOUNT_IDENTITY_FIELDS, ACCOUNT_BILLING_FIELDS, ACCOUNT_INTERNAL_FIELDS, weddingContentFromAccount };
