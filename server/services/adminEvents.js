const mongoose = require("mongoose");
const EventWorkspace = require("../models/EventWorkspace");
const EventEntitlement = require("../models/EventEntitlement");
const EventPurchase = require("../models/EventPurchase");
const WorkspaceInvitation = require("../models/WorkspaceInvitation");
const WhatsAppEventSend = require("../models/WhatsAppEventSend");
const ModerationCase = require("../models/ModerationCase");
const User = require("../models/User");
const audit = require("./adminAudit");
const { EVENT_TYPES } = require("../utils/eventContracts");

// Event administration for every event type (Milestone 5). The owner's guest
// list is summarised as counts only; names, phones and emails are not shown.
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const TIER_LABEL = { free: "Classic", plus: "Plus", pro: "Pro" };
const today = () => new Date().toISOString().slice(0, 10);

// Lifecycle (Milestone 6): draft (with "ready" = set up, not published),
// published, postponed, completed, cancelled, archived. Derived in utils/eventLifecycle.js.
const L = require("../utils/eventLifecycle");
function lifecycle(w) {
  const state = L.stateOf(w);
  return state === "draft" && w.setupState === "ready" ? "ready" : state;
}
const NOT_ARCHIVED = { "lifecycle.archivedAt": { $exists: false } };
const LIVE = { ...NOT_ARCHIVED, "lifecycle.status": { $nin: ["cancelled", "postponed"] } };
const LIFECYCLE_FILTER = {
  draft: () => ({ ...LIVE, setupState: "draft", dataSource: "workspace" }),
  ready: () => ({ ...LIVE, setupState: "ready", dataSource: "workspace", "invitationSettings.published": { $ne: true }, "shared.eventDate": { $gte: today() } }),
  published: () => ({ ...LIVE, dataSource: "workspace", setupState: "ready", "invitationSettings.published": true, "shared.eventDate": { $gte: today() } }),
  postponed: () => ({ ...NOT_ARCHIVED, dataSource: "workspace", "lifecycle.status": "postponed" }),
  completed: () => ({ ...NOT_ARCHIVED, "lifecycle.status": { $ne: "cancelled" }, dataSource: "workspace", setupState: "ready", "shared.eventDate": { $lt: today() } }),
  cancelled: () => ({ ...NOT_ARCHIVED, dataSource: "workspace", "lifecycle.status": "cancelled" }),
  archived: () => ({ dataSource: "workspace", "lifecycle.archivedAt": { $exists: true } }),
  original_wedding: () => ({ dataSource: "legacy_user" }),
};
const titleOf = (w) => w.shared?.title || (w.dataSource === "legacy_user" ? "Wedding (original dashboard)" : "Untitled event");

async function list(query = {}) {
  const filter = {};
  if (EVENT_TYPES.includes(query.type)) filter.type = query.type;
  if (LIFECYCLE_FILTER[query.lifecycle]) Object.assign(filter, LIFECYCLE_FILTER[query.lifecycle]());
  if (query.restricted === "true") filter["adminRestriction.restricted"] = true;
  if (query.upcoming === "true") Object.assign(filter, { "shared.eventDate": { $gte: today() } });
  const q = clean(query.q, 120);
  if (q) {
    const owners = await User.find({ email: new RegExp(escapeRegex(q), "i") }).select("_id").limit(200).lean();
    filter.$or = [{ "shared.title": new RegExp(escapeRegex(q), "i") }, { ownerUserId: { $in: owners.map((o) => o._id) } }];
  }
  if (["free", "plus", "pro", "none"].includes(query.plan)) {
    const withPlan = await EventEntitlement.find(query.plan === "none" ? {} : { tier: query.plan }).distinct("workspaceId");
    filter._id = query.plan === "none" ? { $nin: withPlan } : { $in: withPlan };
    if (query.plan === "none") filter.dataSource = "workspace";
  }
  if (query.reported === "true") filter._id = { ...(filter._id || {}), $in: await ModerationCase.distinct("targetId", { targetType: "event", status: { $in: ["open", "in_review"] } }) };
  const page = Math.max(1, Math.min(1000, Number.parseInt(query.page, 10) || 1));
  const [events, total] = await Promise.all([
    EventWorkspace.find(filter).select("ownerUserId type setupState dataSource shared.title shared.eventDate shared.timezone shared.endsAt invitationSettings.published adminRestriction lifecycle createdAt").sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 25).limit(25).lean(),
    EventWorkspace.countDocuments(filter),
  ]);
  const ids = events.map((e) => e._id);
  const [owners, plans, guests, cases] = await Promise.all([
    User.find({ _id: { $in: events.map((e) => e.ownerUserId) } }).select("email displayName partner1Name partner2Name tier").lean(),
    EventEntitlement.find({ workspaceId: { $in: ids } }).select("workspaceId tier").lean(),
    WorkspaceInvitation.aggregate([{ $match: { workspaceId: { $in: ids }, revokedAt: null } }, { $group: { _id: "$workspaceId", n: { $sum: 1 } } }]),
    ModerationCase.aggregate([{ $match: { targetType: "event", targetId: { $in: ids }, status: { $in: ["open", "in_review"] } } }, { $group: { _id: "$targetId", n: { $sum: 1 } } }]),
  ]);
  const ownerBy = new Map(owners.map((o) => [String(o._id), o]));
  const planBy = new Map(plans.map((p) => [String(p.workspaceId), p.tier]));
  const guestBy = new Map(guests.map((g) => [String(g._id), g.n]));
  const caseBy = new Map(cases.map((c) => [String(c._id), c.n]));
  return {
    events: events.map((e) => {
      const owner = ownerBy.get(String(e.ownerUserId));
      const plan = planBy.get(String(e._id));
      return { id: String(e._id), title: titleOf(e), type: e.type, lifecycle: lifecycle(e), eventDate: e.shared?.eventDate || null, restricted: Boolean(e.adminRestriction?.restricted),
        plan: plan ? TIER_LABEL[plan] : e.dataSource === "legacy_user" ? `Wedding ${owner?.tier === "free" ? "Classic" : owner?.tier ? owner.tier[0].toUpperCase() + owner.tier.slice(1) : "Unpaid"}` : "No plan",
        owner: owner ? { id: String(owner._id), email: owner.email, name: owner.displayName || [owner.partner1Name, owner.partner2Name].filter(Boolean).join(" & ") || owner.email } : null,
        guests: guestBy.get(String(e._id)) || 0, openReports: caseBy.get(String(e._id)) || 0, createdAt: e.createdAt };
    }),
    total, page, pages: Math.max(1, Math.ceil(total / 25)), types: EVENT_TYPES,
  };
}

async function detail(id) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, "Event not found.");
  const e = await EventWorkspace.findById(id).select("ownerUserId type setupState dataSource shared invitationSettings.published invitationSettings.registration.enabled invitationSettings.photo.storageId gallery.photos firstPublishedAt adminRestriction lifecycle createdAt updatedAt host.customCategory").lean();
  if (!e) throw fail(404, "Event not found.");
  const [owner, entitlement, purchases, guestStats, sends, cases] = await Promise.all([
    User.findById(e.ownerUserId).select("email displayName partner1Name partner2Name tier accountStatus createdAt").lean(),
    EventEntitlement.findOne({ workspaceId: e._id }).lean(),
    EventPurchase.find({ workspaceId: e._id }).select("reference tier kind fromTier amountKobo status paidAt createdAt review.state failureReason").sort({ createdAt: -1 }).limit(20).lean(),
    WorkspaceInvitation.aggregate([{ $match: { workspaceId: e._id, revokedAt: null } }, { $group: { _id: null, invitations: { $sum: 1 }, seats: { $sum: "$allowedGuests" }, responded: { $sum: { $cond: ["$hasRSVPed", 1, 0] } }, checkedIn: { $sum: { $cond: ["$checkedIn", 1, 0] } } } }]),
    WhatsAppEventSend.aggregate([{ $match: { workspaceId: e._id } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    ModerationCase.find({ targetType: "event", targetId: e._id }).select("category severity status createdAt reports").sort({ createdAt: -1 }).limit(10).lean(),
  ]);
  const g = guestStats[0] || { invitations: 0, seats: 0, responded: 0, checkedIn: 0 };
  return {
    event: { id: String(e._id), title: titleOf(e), type: e.type, customCategory: e.host?.customCategory || "", lifecycle: lifecycle(e), dataSource: e.dataSource,
      eventDate: e.shared?.eventDate || null, startTime: e.shared?.startTime || null, location: e.shared?.locationName || "", format: e.shared?.format || "physical",
      published: Boolean(e.invitationSettings?.published), registrationOpen: Boolean(e.invitationSettings?.registration?.enabled), firstPublishedAt: e.firstPublishedAt || null,
      restriction: e.adminRestriction?.restricted ? { reason: e.adminRestriction.reason, at: e.adminRestriction.at } : null, createdAt: e.createdAt, updatedAt: e.updatedAt,
      retention: retentionView(e) },
    owner: owner ? { id: String(owner._id), email: owner.email, name: owner.displayName || [owner.partner1Name, owner.partner2Name].filter(Boolean).join(" & ") || owner.email, status: owner.accountStatus?.state || "active", joinedAt: owner.createdAt } : null,
    plan: entitlement ? { tier: entitlement.tier, label: TIER_LABEL[entitlement.tier], activatedAt: entitlement.activatedAt, reference: entitlement.reference, upgrades: (entitlement.upgrades || []).map((u) => ({ from: TIER_LABEL[u.fromTier], to: TIER_LABEL[u.toTier], at: u.at, reference: u.reference })) }
      : e.dataSource === "legacy_user" ? { tier: owner?.tier || "unpaid", label: `Original wedding plan: ${owner?.tier === "free" ? "Classic" : owner?.tier || "unpaid"}`, legacy: true } : null,
    payments: purchases.map((p) => ({ reference: p.reference, label: `${TIER_LABEL[p.tier]}${p.kind === "upgrade" ? ` upgrade from ${TIER_LABEL[p.fromTier]}` : ""}`, amountNgn: p.amountKobo / 100, status: p.status, review: p.review?.state || null, failureReason: p.failureReason || "", at: p.paidAt || p.createdAt })),
    guests: { invitations: g.invitations, seats: g.seats, responded: g.responded, checkedIn: g.checkedIn, note: "Counts only. Guest names and contact details stay private to the organizer." },
    whatsapp: Object.fromEntries(sends.map((s) => [s._id, s.n])),
    cases: cases.map((c) => ({ id: String(c._id), category: c.category, severity: c.severity, status: c.status, reports: c.reports.length, createdAt: c.createdAt })),
    audit: await audit.forTarget("event", e._id),
  };
}

// Restricting an event hides its public invitation and registration pages and
// blocks publishing. The organizer's data is untouched, and lifting the
// restriction restores everything as it was.
async function setRestriction(admin, id, input = {}, { fromCase = false } = {}) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, "Event not found.");
  if (typeof input.restricted !== "boolean") throw fail(400, "Choose restrict or lift.");
  const reason = clean(input.reason, 500);
  if (input.restricted && !reason) throw fail(400, "Give a reason for the restriction.");
  const e = await EventWorkspace.findById(id).select("adminRestriction shared.title dataSource");
  if (!e) throw fail(404, "Event not found.");
  if (e.dataSource !== "workspace") throw fail(409, "Original wedding dashboards are managed from the account, not as events.");
  const before = Boolean(e.adminRestriction?.restricted);
  if (before === input.restricted) return detail(id);
  await EventWorkspace.updateOne({ _id: e._id }, input.restricted ? { $set: { adminRestriction: { restricted: true, reason, at: new Date(), by: admin.id } } } : { $unset: { adminRestriction: 1 } });
  await audit.record(admin, { action: input.restricted ? "event.restrict" : "event.lift_restriction", targetType: "event", targetId: e._id,
    summary: `${input.restricted ? "Restricted" : "Lifted restriction on"} "${titleOf(e)}"${fromCase ? " (moderation case)" : ""}`, reason, before: { restricted: before }, after: { restricted: input.restricted } });
  return detail(id);
}

function retentionView(e) {
  if (e.dataSource === "legacy_user") return { policy: "Original wedding dashboards are not part of event retention. Nothing is archived or removed.", legacy: true };
  const sum = L.summary(e);
  return { state: sum.state, scheduleStatus: sum.scheduleStatus, endedAt: sum.endedAt, archiveAt: sum.archiveAt, guestDataAt: sum.guestDataAt, mediaAt: sum.mediaAt,
    archivedAt: sum.archivedAt, archivedBy: sum.archivedBy, restoredAt: sum.restoredAt, deletionRequestedAt: sum.deletionRequestedAt, deletionRequestNote: e.lifecycle?.deletionRequestNote || "",
    guestDataClearedAt: sum.guestDataClearedAt, mediaClearedAt: sum.mediaClearedAt, photos: (e.gallery?.photos?.length || 0) + (e.invitationSettings?.photo?.storageId ? 1 : 0),
    deletionEnabled: sum.policy.deletionEnabled, firstPublishedAt: e.firstPublishedAt || null,
    policy: `Archived ${L.POLICY.archiveAfterDays} days after the event ends. Guest details are due for removal at ${L.POLICY.guestDataAfterDays} days and photos at ${L.POLICY.mediaAfterDays} days. Removal runs in dry-run mode only until it is authorised. Payment records are always kept.` };
}

module.exports = { list, detail, setRestriction, lifecycle, titleOf };
