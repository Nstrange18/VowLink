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

// There is no organizer "archive" yet, so the lifecycle is derived:
// draft → ready (set up, not published) → published → completed (date passed).
function lifecycle(w) {
  if (w.dataSource === "legacy_user") return "original_wedding";
  if (w.setupState === "draft") return "draft";
  const date = w.shared?.eventDate;
  if (date && date < today()) return "completed";
  return w.invitationSettings?.published ? "published" : "ready";
}
const LIFECYCLE_FILTER = {
  draft: { setupState: "draft", dataSource: "workspace" },
  ready: { setupState: "ready", dataSource: "workspace", "invitationSettings.published": { $ne: true } },
  published: { dataSource: "workspace", "invitationSettings.published": true },
  completed: { dataSource: "workspace", setupState: "ready", "shared.eventDate": { $lt: "" } }, // filled per request
  original_wedding: { dataSource: "legacy_user" },
};
const titleOf = (w) => w.shared?.title || (w.dataSource === "legacy_user" ? "Wedding (original dashboard)" : "Untitled event");

async function list(query = {}) {
  const filter = {};
  if (EVENT_TYPES.includes(query.type)) filter.type = query.type;
  if (LIFECYCLE_FILTER[query.lifecycle]) Object.assign(filter, query.lifecycle === "completed" ? { dataSource: "workspace", setupState: "ready", "shared.eventDate": { $lt: today() } } : LIFECYCLE_FILTER[query.lifecycle]);
  if (query.lifecycle === "published") filter["shared.eventDate"] = { $not: { $lt: today() } };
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
    EventWorkspace.find(filter).select("ownerUserId type setupState dataSource shared.title shared.eventDate invitationSettings.published adminRestriction createdAt").sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 25).limit(25).lean(),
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
  const e = await EventWorkspace.findById(id).select("ownerUserId type setupState dataSource shared invitationSettings.published invitationSettings.registration.enabled firstPublishedAt adminRestriction createdAt updatedAt host.customCategory").lean();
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
      retention: { policy: "No automatic deletion or archiving is scheduled for events. Owners delete their own data; nothing is removed by a timed job.", firstPublishedAt: e.firstPublishedAt || null } },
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

module.exports = { list, detail, setRestriction, lifecycle, titleOf };
