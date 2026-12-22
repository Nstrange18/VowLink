// Feature availability for new event workspaces (dataSource=workspace).
//
// New workspaces carry entitlementPolicy=none: they never inherit a legacy
// account's Classic/Plus/Pro purchase, credits or balances. Paid tools come
// only from that event's own EventEntitlement (one verified purchase = one
// event). Callers load it with attachEntitlement() before checking access.
const { planFor } = require("./eventPlans");

// Preparation tools: free to set up on any event; guests only see them after
// the event is paid for and published.
const INCLUDED_FEATURES = Object.freeze(["schedule", "faq", "wishes", "gifts", "whatsappManual"]);
// Plan tools: gallery on every plan (3 / 10 / 25 photos since December 2026), check-in
// Plus/Pro, staff search and seating Pro.
const PLAN_FEATURES = Object.freeze({
  gallery: (plan) => plan.galleryPhotos > 0,
  // Background music: Plus and Pro, the same plans as on original weddings.
  music: (plan) => Boolean(plan.music),
  checkIn: (plan) => plan.checkIn,
  staffCheckIn: (plan) => plan.staffCheckIn,
  seating: (plan) => plan.seating,
  // API-powered WhatsApp One-Send: Pro only, paid per message from send credits.
  whatsappCloud: (plan) => plan.whatsappOneSend,
});
// Not adapted for workspaces: they need an approved payout owner first.
const DECISION_REQUIRED = Object.freeze(["giftPayments"]);
const FEATURES = Object.freeze([...INCLUDED_FEATURES, ...Object.keys(PLAN_FEATURES), ...DECISION_REQUIRED]);
// Schema ceiling for gallery photos (Pro). The plan decides the actual limit.
const GALLERY_MAX_PHOTOS = 25;

const entitlementOf = (workspace) => workspace?.$locals?.entitlement || null;
async function attachEntitlement(workspace, session) {
  if (!workspace) return workspace;
  const EventEntitlement = require("../models/EventEntitlement");
  const entitlement = await EventEntitlement.findOne({ workspaceId: workspace._id }).session(session || null).lean();
  workspace.$locals = workspace.$locals || {};
  workspace.$locals.entitlement = entitlement && String(entitlement.userId) === String(workspace.ownerUserId) ? entitlement : null;
  return workspace;
}
function featureAccess(workspace, feature) {
  if (!FEATURES.includes(feature)) throw new Error(`Unknown workspace feature: ${feature}`);
  if (!workspace || workspace.dataSource !== "workspace" || workspace.entitlementPolicy !== "none") {
    return { available: false, reason: "unsupported_event" };
  }
  if (INCLUDED_FEATURES.includes(feature)) return { available: true, reason: "included" };
  if (DECISION_REQUIRED.includes(feature)) return { available: false, reason: "decision_required" };
  if (!workspace.$locals || !("entitlement" in workspace.$locals)) throw new Error("Load the event entitlement before checking plan features.");
  const plan = planFor(entitlementOf(workspace)?.tier);
  if (!plan) return { available: false, reason: "plan_required" };
  return PLAN_FEATURES[feature](plan) ? { available: true, reason: "plan" } : { available: false, reason: "upgrade_required" };
}
const featureMap = (workspace) => Object.fromEntries(FEATURES.map((feature) => [feature, featureAccess(workspace, feature)]));
function requireFeature(workspace, feature) {
  const access = featureAccess(workspace, feature);
  if (!access.available) {
    const message = access.reason === "plan_required" ? "Activate a plan for this event to use this tool."
      : access.reason === "upgrade_required" ? "This tool is not included in this event's plan."
        : "This tool is not yet available for new events. No paid plan from another wedding applies here.";
    throw Object.assign(new Error(message), { status: 403, code: "FEATURE_NOT_AVAILABLE", reason: access.reason });
  }
  return access;
}
// An event that already holds more photos than its plan allows keeps them all.
const galleryLimit = (workspace) => {
  const planned = planFor(entitlementOf(workspace)?.tier)?.galleryPhotos || 0;
  return planned ? Math.max(planned, workspace?.gallery?.photos?.length || 0) : 0;
};
module.exports = { INCLUDED_FEATURES, FEATURES, GALLERY_MAX_PHOTOS, attachEntitlement, entitlementOf, featureAccess, featureMap, requireFeature, galleryLimit };
