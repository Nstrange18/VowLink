const express = require("express");
const rateLimit = require("express-rate-limit");
const crypto = require("node:crypto");
const { protect } = require("../middleware/auth");
const { requirePermission, permissionsFor, ROLES } = require("../utils/adminAccess");

// Super Admin control centre API (Milestone 5). Every route loads the account
// from the database and checks one permission; nothing the browser sends can
// grant access. Changes are written to the admin audit log.
const send = (res, error) => {
  if (error.status) return res.status(error.status).json({ message: error.message, code: error.code });
  console.error("[ADMIN]", error.message);
  return res.status(500).json({ message: "Something went wrong. Please retry." });
};
const handle = (fn) => async (req, res) => { try { res.json(await fn(req, res)); } catch (error) { send(res, error); } };
const noStore = (req, res, next) => { res.set("Cache-Control", "no-store"); res.vary("Authorization"); next(); };
const keyByUser = (req) => req.user?.id || rateLimit.ipKeyGenerator(req.ip);
const id = (req) => String(req.params.id);

const overview = require("../services/adminOverview");
const users = require("../services/adminUsers");
const events = require("../services/adminEvents");
const payments = require("../services/adminPayments");
const moderation = require("../services/moderation");
const vendorAdmin = require("../services/vendorAdmin");
const notifications = require("../services/notifications");
const platform = require("../services/adminPlatform");
const audit = require("../services/adminAudit");

const admin = express.Router();
admin.use(noStore, protect, rateLimit({ windowMs: 60 * 1000, max: 300, keyGenerator: keyByUser, standardHeaders: true, legacyHeaders: false }));
const can = requirePermission;

// Who am I, for the console layout. Requires any admin permission.
admin.get("/me", can("overview.read"), (req, res) => res.json({ email: req.admin.email, roles: req.admin.roles.map((r) => ({ key: r, label: ROLES[r]?.label || r })), permissions: req.admin.permissions }));
admin.get("/overview", can("overview.read"), handle((req) => overview.overview(req.query)));

admin.get("/users", can("users.read"), handle((req) => users.list(req.query)));
admin.get("/users/:id", can("users.read"), handle((req) => users.detail(id(req))));
admin.post("/users/:id/status", can("users.manage"), handle((req) => users.setStatus(req.admin, id(req), req.body)));
admin.put("/users/:id/roles", can("roles.manage"), handle((req) => users.setRoles(req.admin, id(req), req.body)));
admin.put("/users/:id/legacy-tier", can("legacy.manage"), handle((req) => users.setLegacyTier(req.admin, id(req), req.body)));

admin.get("/events", can("events.read"), handle((req) => events.list(req.query)));
admin.get("/events/:id", can("events.read"), handle((req) => events.detail(id(req))));
admin.post("/events/:id/restriction", can("events.moderate"), handle((req) => events.setRestriction(req.admin, id(req), req.body)));
// Lifecycle and retention (Milestone 6). Preview can simulate a date; running uses today only.
const lifecycleJobs = require("../services/eventLifecycle");
admin.get("/lifecycle", can("events.read"), handle((req) => {
  const at = typeof req.query.at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.at) ? new Date(`${req.query.at}T12:00:00Z`) : new Date();
  return lifecycleJobs.scan({ now: at, apply: false });
}));
admin.post("/lifecycle/run", can("events.moderate"), handle((req) => lifecycleJobs.scan({ apply: true, admin: req.admin })));
admin.get("/events/:id/cleanup", can("events.read"), handle((req) => lifecycleJobs.cleanupPreview(id(req))));
admin.post("/events/:id/cleanup", can("events.moderate"), handle(async (req) => {
  const kind = req.body?.kind;
  if (!["guest_data", "media"].includes(kind)) throw Object.assign(new Error("Choose guest_data or media."), { status: 400 });
  if (req.body?.confirm !== "REMOVE") throw Object.assign(new Error("Type REMOVE to confirm."), { status: 400 });
  const result = kind === "guest_data" ? await lifecycleJobs.clearGuestData(id(req), { actor: req.admin.email }) : await lifecycleJobs.clearMedia(id(req), { actor: req.admin.email });
  await require("../services/adminAudit").record(req.admin, { action: `event.cleanup_${kind}`, targetType: "event", targetId: id(req), summary: `Removed ${kind === "guest_data" ? "guest personal data" : "event media"}`, after: result });
  return result;
}));

// Vendor review from Milestone 4, now inside the console with audit records.
admin.get("/vendors", can("vendors.read"), handle((req) => vendorAdmin.list(req.query)));
admin.get("/vendors/:id", can("vendors.read"), handle((req) => vendorAdmin.detail(id(req))));
admin.post("/vendors/:id/decision", can("vendors.review"), handle((req) => vendorAdmin.decide(id(req), req.body, req.admin)));
admin.put("/vendors/:id/checks", can("vendors.review"), handle((req) => vendorAdmin.setChecks(id(req), req.body, req.admin)));

admin.get("/moderation", can("moderation.manage"), handle((req) => moderation.list({ ...req.query, adminEmail: req.admin.email })));
admin.get("/moderation/staff", can("moderation.manage"), handle(async () => {
  const staff = await require("../models/User").find({ role: "admin", adminRoles: { $exists: true, $ne: [] } }).select("email role adminRoles accountStatus").lean();
  return { staff: staff.filter((s) => permissionsFor(s).includes("moderation.manage")).map((s) => ({ id: String(s._id), email: s.email })) };
}));
admin.post("/moderation/complaints", can("moderation.manage"), handle((req) => moderation.openComplaint(req.admin, req.body)));
admin.get("/moderation/:id", can("moderation.manage"), handle((req) => moderation.detail(id(req))));
admin.post("/moderation/:id/actions", can("moderation.manage"), handle((req) => moderation.act(req.admin, id(req), req.body)));

admin.get("/payments", can("payments.read"), handle((req) => payments.ledger(req.query)));
admin.get("/payments/attention", can("payments.read"), handle(() => payments.attention()));
// Online cash gifts: VowLink commission by day and event, and gifts held for review.
admin.get("/gifts", can("payments.read"), handle((req) => require("../services/giftPayments").adminReport(req.query)));
admin.get("/gifts/held", can("payments.read"), handle(async () => ({ ...(await require("../services/giftPayments").heldCount()), payoutAccounts: await require("../services/payoutAccounts").unverifiedCount() })));
// Payout accounts Paystack will not pay until someone verifies them in its dashboard.
admin.get("/gifts/payout-accounts", can("payments.read"), handle(() => require("../services/payoutAccounts").toVerify()));
admin.post("/gifts/payout-accounts/refresh", can("payments.review"), handle(async () => { const payouts = require("../services/payoutAccounts"); return { result: await payouts.refreshVerification(), ...(await payouts.toVerify()) }; }));
admin.get("/gifts/review", can("payments.read"), handle(() => require("../services/giftPayments").heldReview()));
admin.post("/gifts/:reference/resolve", can("payments.review"), handle((req) => require("../services/giftPayments").resolveHeld(req.admin, String(req.params.reference), req.body)));
admin.get("/payments/:reference", can("payments.read"), handle((req) => payments.detail(String(req.params.reference))));
admin.post("/payments/:reference/review", can("payments.review"), handle((req) => payments.review(req.admin, String(req.params.reference), req.body)));

admin.get("/platform", can("platform.read"), handle(() => platform.status()));
admin.post("/notifications/listing-reminders", can("notifications.manage"), handle(async (req) => {
  const result = await notifications.runListingReminders();
  await audit.record(req.admin, { action: "notifications.listing_reminders", targetType: "notification", targetId: "listing-reminders", summary: `Ran listing reminders: ${result.created} new of ${result.checked} listings checked` });
  return result;
}));
admin.get("/notifications/history", can("notifications.manage"), handle(async (req) => {
  const Notification = require("../models/Notification");
  const filter = ["organizer", "vendor", "admin"].includes(req.query.audience) ? { audience: req.query.audience } : {};
  const items = await Notification.find(filter).sort({ createdAt: -1 }).limit(100).populate("userId", "email").lean();
  return { notifications: items.map((n) => ({ id: String(n._id), to: n.userId?.email || "", audience: n.audience, kind: n.kind, title: n.title, createdAt: n.createdAt, readAt: n.readAt, delivery: n.delivery })) };
}));
admin.get("/audit", can("audit.read"), handle((req) => audit.list(req.query)));

// ── /api/notifications: any signed-in account's own notifications ──────────
const own = express.Router();
own.use(noStore, protect, rateLimit({ windowMs: 60 * 1000, max: 120, keyGenerator: keyByUser, standardHeaders: true, legacyHeaders: false }));
own.get("/", handle((req) => notifications.mine(req.user.id, req.query)));
own.get("/count", handle((req) => notifications.unreadCount(req.user.id)));
own.post("/read", handle((req) => notifications.markRead(req.user.id, req.body?.ids)));
own.put("/preferences", handle((req) => notifications.setPrefs(req.user.id, req.body)));

// ── /api/reports: public event reports from invitation or registration pages ─
const reports = express.Router();
reports.use(noStore);
const reportLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false, message: { message: "Too many reports from this network. Please try again later." } });
const hashIp = (ip) => crypto.createHmac("sha256", process.env.JWT_SECRET || "vowlink").update(String(ip || "")).digest("hex").slice(0, 32);
reports.post("/events", reportLimit, handle(async (req) => {
  const body = req.body || {};
  const EventWorkspace = require("../models/EventWorkspace");
  const WorkspaceInvitation = require("../models/WorkspaceInvitation");
  let event = null;
  if (typeof body.token === "string" && /^[A-Za-z0-9_-]{6,120}$/.test(body.token)) {
    const guest = await WorkspaceInvitation.findOne({ slug: body.token, revokedAt: null }).select("workspaceId").lean();
    if (guest) event = await EventWorkspace.findById(guest.workspaceId).select("shared.title").lean();
  } else if (typeof body.slug === "string" && /^[a-z0-9-]{3,120}$/.test(body.slug)) {
    event = await EventWorkspace.findOne({ "invitationSettings.registration.slug": body.slug }).select("shared.title").lean();
  }
  if (!event) throw Object.assign(new Error("This event could not be found."), { status: 404 });
  if (!moderation.EVENT_REASONS.includes(body.reason)) throw Object.assign(new Error("Choose a reason for the report."), { status: 400 });
  const message = String(body.message || "").trim();
  if (message.length < 10) throw Object.assign(new Error("Tell us what is wrong (at least 10 characters)."), { status: 400 });
  let reporterUserId = null;
  try { const token = req.get("Authorization")?.match(/^Bearer (.+)$/)?.[1]; if (token) reporterUserId = require("jsonwebtoken").verify(token, process.env.JWT_SECRET).id; } catch { reporterUserId = null; }
  const reporterHash = hashIp(req.ip);
  const ModerationCase = require("../models/ModerationCase");
  const recent = await ModerationCase.exists({ targetType: "event", targetId: event._id, reports: { $elemMatch: { reporterHash, at: { $gt: new Date(Date.now() - 24 * 60 * 60 * 1000) } } } });
  if (recent) return { received: true };
  const result = await moderation.fileReport({ targetType: "event", targetId: event._id, targetLabel: event.shared?.title || "Untitled event", reason: body.reason, message,
    reporterEmail: typeof body.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()) ? body.email.trim() : "", reporterUserId, reporterHash });
  // An automatic hold on an event restricts its public pages, same rule as vendors.
  if (result.autoHold) await EventWorkspace.updateOne({ _id: event._id, "adminRestriction.restricted": { $ne: true } }, { $set: { adminRestriction: { restricted: true, reason: "Temporarily hidden after serious reports; waiting for review.", at: new Date() } } });
  return { received: true };
}));

module.exports = { admin, notifications: own, reports };
