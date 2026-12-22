const { setSuspended } = require("../utils/suspendedAccounts");
const { getWhatsAppWallet } = require("../utils/whatsappCredits");
const mongoose = require("mongoose");
const User = require("../models/User");
const EventWorkspace = require("../models/EventWorkspace");
const EventEntitlement = require("../models/EventEntitlement");
const EventPurchase = require("../models/EventPurchase");
const LegacyPlanPurchase = require("../models/LegacyPlanPurchase");
const VendorProfile = require("../models/VendorProfile");
const VendorPayment = require("../models/VendorPayment");
const WhatsAppPackCheckout = require("../models/WhatsAppPackCheckout");
const Invitation = require("../models/Invitation");
const ModerationCase = require("../models/ModerationCase");
const audit = require("./adminAudit");
const { ROLES, ROLE_KEYS, isSuperAdmin } = require("../utils/adminAccess");
const { listingState } = require("./vendorWorkspace");

// User and organizer administration (Milestone 5). Guest lists and guest
// contact details are never returned here; only counts.
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const nameOf = (u) => u.displayName || [u.partner1Name, u.partner2Name].filter(Boolean).join(" & ") || u.email;
const isLegacy = (u) => u.accountMode !== "events" && Boolean(u.partner1Name && u.partner2Name);
const TIER_LABEL = { unpaid: "Unpaid", free: "Classic", plus: "Plus", pro: "Pro" };
const FIELDS = "email displayName partner1Name partner2Name accountMode role adminRoles accountStatus tier createdAt weddingDate whatsappCloudIncludedSends whatsappCloudExtraSends whatsappCloudSendsUsed whatsappEventSendsUsed";
// Complimentary sends (original wedding Pro only) and purchased credits are shown apart.
const whatsappBalance = (u) => { const w = getWhatsAppWallet(u); return w.complimentaryRemaining + w.purchasedRemaining; };

async function list(query = {}) {
  const filter = {};
  const q = clean(query.q, 120);
  if (q) filter.$or = [{ email: new RegExp(escapeRegex(q), "i") }, { displayName: new RegExp(escapeRegex(q), "i") }, { partner1Name: new RegExp(escapeRegex(q), "i") }, { partner2Name: new RegExp(escapeRegex(q), "i") }];
  const kind = query.kind;
  if (kind === "admins") filter.role = "admin";
  else if (kind === "legacy") Object.assign(filter, { role: "user", accountMode: { $ne: "events" }, partner1Name: { $nin: [null, ""] } });
  else if (kind === "suspended") filter["accountStatus.state"] = "suspended";
  else if (kind === "organizers") filter._id = { $in: await EventWorkspace.distinct("ownerUserId") };
  else if (kind === "vendors") filter._id = { $in: await VendorProfile.distinct("userId") };
  const since = query.since && !Number.isNaN(Date.parse(query.since)) ? new Date(query.since) : null;
  if (since) filter.createdAt = { $gte: since };
  const page = Math.max(1, Math.min(1000, Number.parseInt(query.page, 10) || 1));
  const [users, total] = await Promise.all([
    User.find(filter).select(FIELDS).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 25).limit(25).lean(),
    User.countDocuments(filter),
  ]);
  const ids = users.map((u) => u._id);
  const [eventCounts, vendors] = await Promise.all([
    EventWorkspace.aggregate([{ $match: { ownerUserId: { $in: ids } } }, { $group: { _id: "$ownerUserId", n: { $sum: 1 } } }]),
    VendorProfile.find({ userId: { $in: ids } }).select("userId status businessName").lean(),
  ]);
  const events = new Map(eventCounts.map((e) => [String(e._id), e.n]));
  const vendorBy = new Map(vendors.map((v) => [String(v.userId), v]));
  return {
    users: users.map((u) => ({ id: String(u._id), name: nameOf(u), email: u.email, platform: u.role === "admin", roles: u.adminRoles || [], legacyWedding: isLegacy(u),
      legacyTier: isLegacy(u) ? TIER_LABEL[u.tier || "unpaid"] : null, events: events.get(String(u._id)) || 0, vendor: vendorBy.has(String(u._id)) ? vendorBy.get(String(u._id)).status : null,
      status: u.accountStatus?.state || "active", joinedAt: u.createdAt })),
    total, page, pages: Math.max(1, Math.ceil(total / 25)),
  };
}

async function load(id) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, "Account not found.");
  const user = await User.findById(id).select(FIELDS).lean();
  if (!user) throw fail(404, "Account not found.");
  return user;
}

async function detail(id) {
  const user = await load(id);
  const [workspaces, vendor, purchases, packs, vendorPayments, cases, legacyGuests, weddingPlans] = await Promise.all([
    EventWorkspace.find({ ownerUserId: user._id }).select("type setupState dataSource shared.title shared.eventDate invitationSettings.published firstPublishedAt adminRestriction createdAt").sort({ createdAt: -1 }).limit(50).lean(),
    VendorProfile.findOne({ userId: user._id }).lean(),
    EventPurchase.find({ userId: user._id }).select("reference tier kind fromTier amountKobo status createdAt paidAt workspaceId review.state").sort({ createdAt: -1 }).limit(20).lean(),
    WhatsAppPackCheckout.find({ userId: user._id }).select("reference sends amountKobo status createdAt").sort({ createdAt: -1 }).limit(20).lean(),
    VendorPayment.find({ userId: user._id }).select("reference amountKobo status createdAt paidAt periodEnd").sort({ createdAt: -1 }).limit(20).lean(),
    ModerationCase.find({ targetType: "account", targetId: user._id }).select("category severity status createdAt").sort({ createdAt: -1 }).limit(10).lean(),
    isLegacy(user) ? Invitation.countDocuments({ userId: user._id }) : Promise.resolve(null),
    LegacyPlanPurchase.find({ userId: user._id }).select("reference kind fromTier tier amountKobo status reviewReason paidAt createdAt").sort({ createdAt: -1 }).limit(20).lean(),
  ]);
  const entitlements = await EventEntitlement.find({ workspaceId: { $in: workspaces.map((w) => w._id) } }).select("workspaceId tier").lean();
  const plans = new Map(entitlements.map((e) => [String(e.workspaceId), e.tier]));
  const { lifecycle } = require("./adminEvents");
  return {
    user: { id: String(user._id), name: nameOf(user), email: user.email, platform: user.role === "admin", roles: user.adminRoles || [], status: user.accountStatus?.state || "active",
      statusReason: user.accountStatus?.reason || "", statusChangedAt: user.accountStatus?.changedAt || null, joinedAt: user.createdAt, accountMode: user.accountMode || "legacy",
      legacyWedding: isLegacy(user) ? { tier: user.tier || "unpaid", tierLabel: TIER_LABEL[user.tier || "unpaid"], weddingDate: user.weddingDate || null, guestInvitations: legacyGuests } : null,
      whatsapp: (({ complimentary, complimentaryRemaining, purchased, purchasedRemaining, weddingUsed, eventUsed }) => ({ balance: complimentaryRemaining + purchasedRemaining, used: weddingUsed + eventUsed,
        complimentary: { total: complimentary, remaining: complimentaryRemaining, usableFor: "original wedding" }, purchased: { total: purchased, remaining: purchasedRemaining } }))(getWhatsAppWallet(user)) },
    events: workspaces.map((w) => ({ id: String(w._id), title: w.shared?.title || (w.dataSource === "legacy_user" ? "Wedding (original dashboard)" : "Untitled event"), type: w.type,
      plan: plans.get(String(w._id)) || (w.dataSource === "legacy_user" ? `legacy:${user.tier || "unpaid"}` : "none"), lifecycle: lifecycle(w), eventDate: w.shared?.eventDate || null,
      restricted: Boolean(w.adminRestriction?.restricted), createdAt: w.createdAt })),
    vendor: vendor ? { id: String(vendor._id), businessName: vendor.businessName, status: vendor.status, verified: Boolean(vendor.verification?.verifiedAt), listing: listingState(vendor) } : null,
    payments: [
      ...purchases.map((p) => ({ kind: p.kind === "upgrade" ? "event_upgrade" : "event_plan", reference: p.reference, label: `${TIER_LABEL[p.tier]}${p.kind === "upgrade" ? ` upgrade from ${TIER_LABEL[p.fromTier]}` : ""}`, amountNgn: p.amountKobo / 100, status: p.status, review: p.review?.state || null, at: p.paidAt || p.createdAt })),
      ...weddingPlans.map((p) => ({ kind: p.kind === "upgrade" ? "wedding_upgrade" : "wedding_plan", reference: p.reference, label: `Original wedding ${TIER_LABEL[p.tier]}${p.kind === "upgrade" ? ` upgrade from ${TIER_LABEL[p.fromTier]}` : ""}`, amountNgn: p.amountKobo / 100, status: p.status, review: p.status === "needs_review" ? p.reviewReason : null, at: p.paidAt || p.createdAt })),
      ...packs.map((p) => ({ kind: "whatsapp_credits", reference: p.reference, label: `${p.sends} WhatsApp credits`, amountNgn: p.amountKobo / 100, status: p.status, at: p.createdAt })),
      ...vendorPayments.map((p) => ({ kind: "vendor_listing", reference: p.reference, label: "Vendor listing, 30 days", amountNgn: p.amountKobo / 100, status: p.status, at: p.paidAt || p.createdAt })),
    ].sort((a, b) => new Date(b.at) - new Date(a.at)),
    cases: cases.map((c) => ({ id: String(c._id), category: c.category, severity: c.severity, status: c.status, createdAt: c.createdAt })),
    audit: await audit.forTarget("user", user._id),
    roleOptions: ROLE_KEYS.map((key) => ({ key, label: ROLES[key].label })),
  };
}

async function activeSuperAdmins(excludeId) {
  const admins = await User.find({ role: "admin", adminRoles: "super_admin", _id: { $ne: excludeId } }).select("role adminRoles accountStatus").lean();
  return admins.filter(isSuperAdmin).length;
}

async function setStatus(admin, id, input = {}, { fromCase = false } = {}) {
  const state = ["active", "suspended"].includes(input.state) ? input.state : null;
  if (!state) throw fail(400, "Choose active or suspended.");
  const reason = clean(input.reason, 500);
  if (state === "suspended" && !reason) throw fail(400, "Give a reason for the suspension.");
  const user = await load(id);
  if (String(user._id) === admin.id) throw fail(409, "You cannot change your own account status.");
  if (state === "suspended" && isSuperAdmin(user) && await activeSuperAdmins(user._id) === 0) throw fail(409, "VowLink must keep at least one active Super Admin.");
  const before = user.accountStatus?.state || "active";
  if (before === state) return detail(id);
  await User.updateOne({ _id: user._id }, { $set: { accountStatus: { state, reason, changedAt: new Date(), changedBy: admin.id } } });
  setSuspended(user._id, state === "suspended");
  await audit.record(admin, { action: state === "suspended" ? "user.suspend" : "user.reactivate", targetType: "user", targetId: user._id,
    summary: `${state === "suspended" ? "Suspended" : "Reactivated"} ${user.email}${fromCase ? " (moderation case)" : ""}`, reason, before: { status: before }, after: { status: state } });
  return detail(id);
}

async function setRoles(admin, id, input = {}) {
  const roles = Array.isArray(input.roles) ? [...new Set(input.roles.map(String))] : null;
  if (!roles || roles.some((r) => !ROLE_KEYS.includes(r))) throw fail(400, "Choose valid admin roles.");
  const reason = clean(input.reason, 500);
  if (!reason) throw fail(400, "Give a reason for the role change.");
  const user = await load(id);
  // Roles go only on platform staff accounts. Organizer and vendor accounts
  // never become admins from here; staff accounts are created with the
  // grant-admin-role script (see docs/super-admin-milestone-5.md).
  if (user.role !== "admin") throw fail(409, "Admin roles can only be given to VowLink staff accounts, not organizer or vendor accounts.");
  if (String(user._id) === admin.id && !roles.includes("super_admin")) throw fail(409, "You cannot remove your own Super Admin role.");
  if ((user.adminRoles || []).includes("super_admin") && !roles.includes("super_admin") && await activeSuperAdmins(user._id) === 0) throw fail(409, "VowLink must keep at least one active Super Admin.");
  const before = user.adminRoles || [];
  await User.updateOne({ _id: user._id }, { $set: { adminRoles: roles } });
  await audit.record(admin, { action: "user.roles", targetType: "user", targetId: user._id, summary: `Admin roles for ${user.email}: ${roles.length ? roles.join(", ") : "none"}`, reason, before: { roles: before }, after: { roles } });
  return detail(id);
}

async function setLegacyTier(admin, id, input = {}) {
  const tier = ["unpaid", "free", "plus", "pro"].includes(input.tier) ? input.tier : null;
  if (!tier) throw fail(400, "Invalid tier.");
  const reason = clean(input.reason, 500);
  if (!reason) throw fail(400, "Give a reason for changing this plan.");
  const user = await load(id);
  if (!isLegacy(user)) throw fail(409, "Only original wedding accounts have an account-wide plan. New events have their own plan.");
  const before = user.tier || "unpaid";
  await User.updateOne({ _id: user._id }, { $set: { tier } });
  await audit.record(admin, { action: "user.legacy_tier", targetType: "user", targetId: user._id, summary: `Wedding plan for ${user.email}: ${TIER_LABEL[before]} → ${TIER_LABEL[tier]}`, reason, before: { tier: before }, after: { tier } });
  return detail(id);
}

module.exports = { list, detail, setStatus, setRoles, setLegacyTier, isLegacy, nameOf, TIER_LABEL, whatsappBalance };
