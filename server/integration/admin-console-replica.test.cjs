// Real MongoDB (replica set) integration tests for the Super Admin control centre (Milestone 5).
// Run from server/: node --test integration/admin-console-replica.test.cjs
// No network: external TCP and fetch are blocked.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const net = require("node:net");
const http = require("node:http");

for (const key of Object.keys(process.env)) {
  if (!/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|HOME|NODE_TEST_CONTEXT)$/i.test(key)) delete process.env[key];
}
Object.assign(process.env, { NODE_ENV: "test", JWT_SECRET: crypto.randomBytes(32).toString("hex"), JWT_REFRESH_SECRET: crypto.randomBytes(32).toString("hex"),
  PUBLIC_SITE_URL: "https://vowlink.example", VENDOR_MARKETPLACE_ENABLED: "true", EVENT_WORKSPACE_INVITATIONS_ENABLED: "true", EMAIL_DELIVERY: "log" });
let externalAttempts = 0;
const originalConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof options === "object" ? options.host : args[1];
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) { externalAttempts++; throw new Error("Integration tests block external TCP."); }
  return originalConnect.apply(this, args);
};
const originalFetch = globalThis.fetch;
globalThis.fetch = () => { externalAttempts++; throw new Error("Integration tests block provider fetch."); };

const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const express = require("express");
const request = require("supertest");
const { startLocalReplica } = require("../scripts/local-replica.cjs");
let replica, server, User, Workspace, Audit, Case, Purchase;
let superAdmin, superToken, support, supportToken, moderator, moderatorToken;

const session = (user, claims = {}) => jwt.sign({ id: user._id, email: user.email, role: user.role || "user", ...claims }, process.env.JWT_SECRET, { expiresIn: "1h" });
const as = (req, token) => req.set("Authorization", `Bearer ${token}`);
const DAY = 24 * 60 * 60 * 1000;
async function organizer(email, extra = {}) {
  const user = await User.create({ email, password: await bcrypt.hash("Synthetic123!", 4), displayName: "Synthetic organizer", accountMode: "events", ...extra });
  return { user, token: session(user) };
}
async function publishedEvent(owner, title = "Synthetic launch") {
  const event = await Workspace.create({ ownerUserId: owner._id, type: "conference", setupState: "ready", shared: { title, eventDate: "2031-05-01", timezone: "Africa/Lagos", locationState: "to_be_announced" },
    host: { hostName: "Synthetic Co." }, invitationSettings: { template: "minimalist", accent: "#1f3a5f", message: "Join us.", published: true } });
  const reference = `vowlink-event-${crypto.randomUUID()}`;
  const purchase = await Purchase.create({ workspaceId: event._id, userId: owner._id, tier: "plus", amountKobo: 200000, currency: "NGN", pricingVersion: "synthetic", reference, email: owner.email, status: "success", paidAt: new Date() });
  await require("../models/EventEntitlement").create({ workspaceId: event._id, userId: owner._id, tier: "plus", purchaseId: purchase._id, reference, pricingVersion: "synthetic", activatedAt: new Date() });
  const guest = await require("../services/workspaceInvitations").createGuest(owner._id, event._id, crypto.randomUUID(), { guestName: "Synthetic guest", allowedGuests: 2, category: "Friend" });
  return { event, token: guest.token, reference };
}

before(async () => {
  replica = await startLocalReplica({ database: "vowlink_admin_integration" });
  await mongoose.connect(replica.uri, { serverSelectionTimeoutMS: 10000 });
  User = require("../models/User"); Workspace = require("../models/EventWorkspace"); Audit = require("../models/AdminAuditLog"); Case = require("../models/ModerationCase"); Purchase = require("../models/EventPurchase");
  await Promise.all([User.init(), Workspace.init(), Audit.init(), Case.init(), Purchase.init(), require("../models/Notification").init(), require("../models/EventEntitlement").init(), require("../models/WorkspaceInvitation").init()]);
  superAdmin = await User.create({ email: "owner@example.test", password: "x", displayName: "Synthetic owner", role: "admin", accountMode: "events", adminRoles: ["super_admin"] });
  support = await User.create({ email: "support@example.test", password: "x", displayName: "Support", role: "admin", accountMode: "events", adminRoles: ["support"] });
  moderator = await User.create({ email: "mod@example.test", password: "x", displayName: "Moderator", role: "admin", accountMode: "events", adminRoles: ["moderator"] });
  superToken = session(superAdmin); supportToken = session(support); moderatorToken = session(moderator);
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json());
  const admin = require("../routes/adminRoutes");
  app.use("/api/admin", admin.admin); app.use("/api/notifications", admin.notifications); app.use("/api/reports", admin.reports);
  app.use("/api/public-events", require("../routes/publicEventRoutes"));
  app.use("/api/events", require("../routes/eventRoutes"));
  app.use("/api", require("../middleware/legacyEventBoundary").legacyEventBoundary);
  app.use("/api/auth", require("../routes/authRoutes"));
  app.use("/api/super-admin", require("../routes/superAdminRoutes"));
  server = http.createServer(app);
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
}, { timeout: 60000 });
after(async () => {
  try {
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect(); await replica?.stop();
    assert.equal(externalAttempts, 0, "No external service calls are permitted.");
  } finally { net.Socket.prototype.connect = originalConnect; globalThis.fetch = originalFetch; }
});

test("A: no one reaches admin APIs without a stored admin role, whatever the browser sends", async () => {
  const { user, token } = await organizer("plain@example.test");
  for (const path of ["/api/admin/me", "/api/admin/overview", "/api/admin/users", "/api/admin/events", "/api/admin/payments", "/api/admin/moderation", "/api/admin/audit", "/api/admin/platform"]) {
    assert.equal((await request(server).get(path)).status, 401, `${path} needs a session`);
    assert.equal((await as(request(server).get(path), token)).status, 403, `${path} refuses an organizer`);
  }
  // A forged token claiming admin, and a request body asking for roles, change nothing.
  const forged = session(user, { role: "admin", adminRoles: ["super_admin"], adminPermissions: ["roles.manage"] });
  assert.equal((await as(request(server).get("/api/admin/overview"), forged)).status, 403);
  assert.equal((await as(request(server).put(`/api/admin/users/${user._id}/roles`), token).send({ roles: ["super_admin"], reason: "please" })).status, 403);
  assert.equal((await request(server).post("/api/auth/make-admin-dev").send({ email: user.email })).status, 410);
  assert.equal((await User.findById(user._id).lean()).role, "user");
  // The old hardcoded owner email grants nothing without a stored role.
  const legacyOwner = await User.create({ email: "nwubachukwuemelie@gmail.com", password: "x", partner1Name: "Synthetic", partner2Name: "Owner", role: "admin" });
  assert.equal((await as(request(server).get("/api/admin/overview"), session(legacyOwner))).status, 403, "role admin without adminRoles is refused");
  assert.equal((await as(request(server).get("/api/super-admin/couples"), session(legacyOwner))).status, 403, "the original admin API uses the same rule");
  await User.deleteOne({ _id: legacyOwner._id });
  // A suspended Super Admin loses access at once.
  const suspended = await User.create({ email: "gone@example.test", password: "x", displayName: "Gone", role: "admin", accountMode: "events", adminRoles: ["super_admin"], accountStatus: { state: "suspended", reason: "left" } });
  assert.equal((await as(request(server).get("/api/admin/overview"), session(suspended))).status, 403);
  const me = await as(request(server).get("/api/admin/me"), superToken);
  assert.equal(me.status, 200);
  assert.ok(me.body.permissions.includes("roles.manage"));
});

test("B: roles limit what each admin can change", async () => {
  const { user } = await organizer("target@example.test");
  assert.equal((await as(request(server).get("/api/admin/users"), supportToken)).status, 200, "support can read accounts");
  assert.equal((await as(request(server).get(`/api/admin/users/${user._id}`), supportToken)).status, 200);
  assert.equal((await as(request(server).post(`/api/admin/users/${user._id}/status`), supportToken).send({ state: "suspended", reason: "x" })).status, 403);
  assert.equal((await as(request(server).get("/api/admin/moderation"), supportToken)).status, 403, "support cannot moderate");
  assert.equal((await as(request(server).get("/api/admin/payments"), moderatorToken)).status, 403, "moderators cannot see payments");
  assert.equal((await as(request(server).put(`/api/admin/users/${moderator._id}/roles`), moderatorToken).send({ roles: ["super_admin"], reason: "promote me" })).status, 403);
  assert.equal((await as(request(server).get("/api/admin/platform"), supportToken)).status, 403);
});

test("C: suspending an account needs a reason, blocks sign-in and is audited; it can be reversed", async () => {
  const { user } = await organizer("suspend-me@example.test");
  assert.equal((await as(request(server).post(`/api/admin/users/${user._id}/status`), superToken).send({ state: "suspended" })).status, 400, "a reason is required");
  const openSession = jwt.sign({ id: user._id, email: user.email, role: "user" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  assert.equal((await as(request(server).get("/api/notifications"), openSession)).status, 200);
  const done = await as(request(server).post(`/api/admin/users/${user._id}/status`), superToken).send({ state: "suspended", reason: "Synthetic fraud check" });
  assert.equal(done.status, 200);
  assert.equal(done.body.user.status, "suspended");
  assert.equal(done.body.audit[0].action, "user.suspend");
  assert.equal(done.body.audit[0].actor, "owner@example.test");
  const login = await request(server).post("/api/auth/login").send({ email: user.email, password: "Synthetic123!" });
  assert.equal(login.status, 403);
  assert.equal(login.body.code, "ACCOUNT_SUSPENDED");
  const blocked = await as(request(server).get("/api/notifications"), openSession);
  assert.equal(blocked.body.code, "ACCOUNT_SUSPENDED", "a session that is already open ends at once");
  const refresh = await request(server).post("/api/auth/refresh").send({ refreshToken: jwt.sign({ id: user._id }, process.env.JWT_REFRESH_SECRET) });
  assert.equal(refresh.status, 401, "existing sessions end at the next refresh");
  await as(request(server).post(`/api/admin/users/${user._id}/status`), superToken).send({ state: "active" });
  assert.equal((await request(server).post("/api/auth/login").send({ email: user.email, password: "Synthetic123!" })).status, 200);
  assert.equal(await Audit.countDocuments({ targetType: "user", targetId: String(user._id) }), 2);
  assert.equal((await as(request(server).post(`/api/admin/users/${superAdmin._id}/status`), superToken).send({ state: "suspended", reason: "x" })).status, 409, "not your own account");
});

test("D: role changes are guarded and audited", async () => {
  const { user } = await organizer("customer@example.test");
  assert.equal((await as(request(server).put(`/api/admin/users/${user._id}/roles`), superToken).send({ roles: ["support"], reason: "help" })).status, 409, "customer accounts never become staff");
  assert.equal((await as(request(server).put(`/api/admin/users/${superAdmin._id}/roles`), superToken).send({ roles: ["support"], reason: "oops" })).status, 409, "cannot drop your own Super Admin role");
  assert.equal((await as(request(server).put(`/api/admin/users/${support._id}/roles`), superToken).send({ roles: ["support", "nope"], reason: "x" })).status, 400);
  const changed = await as(request(server).put(`/api/admin/users/${support._id}/roles`), superToken).send({ roles: ["support", "finance"], reason: "Covers refunds this month" });
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.body.user.roles, ["support", "finance"]);
  assert.equal((await as(request(server).get("/api/admin/payments"), supportToken)).status, 200, "takes effect on the next request");
  const entry = await Audit.findOne({ action: "user.roles", targetId: String(support._id) }).lean();
  assert.deepEqual(entry.before.roles, ["support"]);
  assert.equal(entry.reason, "Covers refunds this month");
  await as(request(server).put(`/api/admin/users/${support._id}/roles`), superToken).send({ roles: ["support"], reason: "Back to support" });
});

test("E: restricting an event hides its public page and blocks publishing until lifted", async () => {
  const { user, token } = await organizer("events-owner@example.test");
  const { event, token: invite } = await publishedEvent(user);
  assert.equal((await request(server).get(`/api/public-events/invitations/${invite}`)).status, 200);
  const list = await as(request(server).get("/api/admin/events"), supportToken).query({ type: "conference" });
  assert.ok(list.body.events.some((e) => e.id === String(event._id)));
  const detail = await as(request(server).get(`/api/admin/events/${event._id}`), supportToken);
  assert.equal(detail.body.guests.invitations, 1);
  assert.equal(JSON.stringify(detail.body).includes("Synthetic guest"), false, "guest names are never sent to admins");
  assert.equal((await as(request(server).post(`/api/admin/events/${event._id}/restriction`), supportToken).send({ restricted: true, reason: "x" })).status, 403);
  assert.equal((await as(request(server).post(`/api/admin/events/${event._id}/restriction`), moderatorToken).send({ restricted: true })).status, 400, "needs a reason");
  const restricted = await as(request(server).post(`/api/admin/events/${event._id}/restriction`), moderatorToken).send({ restricted: true, reason: "Synthetic spam review" });
  assert.equal(restricted.status, 200);
  assert.equal((await request(server).get(`/api/public-events/invitations/${invite}`)).status, 404, "public page is off");
  // The organizer cannot publish again while restricted.
  await Workspace.updateOne({ _id: event._id }, { $set: { 'invitationSettings.published': false } });
  const current = await Workspace.findById(event._id).lean();
  await assert.rejects(require('../services/workspaceInvitations').saveSettings(String(user._id), String(event._id), { revision: current.__v, template: 'minimalist', accent: '#1f3a5f', message: 'Join us.', published: true }),
    (error) => error.code === 'EVENT_RESTRICTED' && error.status === 403);
  void token;
  await as(request(server).post(`/api/admin/events/${event._id}/restriction`), moderatorToken).send({ restricted: false });
  assert.equal(await Audit.countDocuments({ targetType: "event", targetId: String(event._id) }), 2);
  assert.deepEqual((await Workspace.findById(event._id).lean()).adminRestriction, undefined);
});

test("F: event reports open one case; decisions apply, reverse and stay in the history", async () => {
  const { user } = await organizer("reported@example.test");
  const { event, token: invite } = await publishedEvent(user, "Synthetic reported event");
  assert.equal((await request(server).post("/api/reports/events").send({ token: invite, reason: "spam_event", message: "short" })).status, 400);
  const r = await request(server).post("/api/reports/events").set("X-Forwarded-For", "10.1.0.1").send({ token: invite, reason: "spam_event", message: "Synthetic: advertising an unrelated scheme.", email: "reporter@example.test" });
  assert.equal(r.status, 200);
  await request(server).post("/api/reports/events").set("X-Forwarded-For", "10.1.0.2").send({ token: invite, reason: "privacy", message: "Synthetic: shows a private phone number." });
  const cases = await as(request(server).get("/api/admin/moderation"), moderatorToken).query({ targetType: "event" });
  const item = cases.body.cases.find((c) => c.targetId === String(event._id));
  assert.equal(item.reportCount, 2, "reports about one event join one case");
  const detail = await as(request(server).get(`/api/admin/moderation/${item.id}`), moderatorToken);
  assert.equal(JSON.stringify(detail.body).includes("reporterHash"), false, "network hashes stay on the server");
  assert.equal((await as(request(server).post(`/api/admin/moderation/${item.id}/actions`), moderatorToken).send({ action: "resolve", effect: "hide" })).status, 400, "decision text required");
  await as(request(server).post(`/api/admin/moderation/${item.id}/actions`), moderatorToken).send({ action: "assign", assigneeId: String(moderator._id) });
  const resolved = await as(request(server).post(`/api/admin/moderation/${item.id}/actions`), moderatorToken).send({ action: "resolve", effect: "hide", note: "Confirmed spam; restricted." });
  assert.equal(resolved.body.case.status, "resolved");
  assert.equal((await request(server).get(`/api/public-events/invitations/${invite}`)).status, 404);
  const reopened = await as(request(server).post(`/api/admin/moderation/${item.id}/actions`), superToken).send({ action: "reopen", effect: "unhide", note: "Organizer removed the content; appeal accepted." });
  assert.equal(reopened.body.case.status, "in_review");
  assert.equal((await request(server).get(`/api/public-events/invitations/${invite}`)).status, 200, "reversal restores the page");
  const history = reopened.body.case.history.map((h) => h.action);
  for (const action of ["opened", "report_added", "assign", "resolve", "reopen"]) assert.ok(history.includes(action), `history has ${action}`);
  assert.ok(reopened.body.audit.length >= 3);
  assert.equal(await Audit.countDocuments({ targetType: "event", targetId: String(event._id) }), 2, "the event's own audit shows restrict and lift");
});

test("G: automatic holds need established reporters and are not re-applied after an admin clears one", async () => {
  const moderation = require("../services/moderation");
  const target = new mongoose.Types.ObjectId();
  const fresh = await User.create({ email: "fresh@example.test", password: "x", displayName: "Fresh", accountMode: "events" });
  const a = await moderation.fileReport({ targetType: "account", targetId: target, targetLabel: "Synthetic", reason: "account_abuse", message: "Synthetic one", reporterUserId: fresh._id, reporterHash: "n1" });
  const b = await moderation.fileReport({ targetType: "account", targetId: target, targetLabel: "Synthetic", reason: "account_abuse", message: "Synthetic two", reporterHash: "n2" });
  assert.equal(a.autoHold || b.autoHold, false, "new accounts and anonymous reporters cannot trigger a hold");
  assert.equal((await Case.findById(b.caseId)).severity, "high", "but the case is escalated");
  const old = await User.create({ email: "established@example.test", password: "x", displayName: "Established", accountMode: "events" });
  await User.collection.updateOne({ _id: old._id }, { $set: { createdAt: new Date(Date.now() - 60 * DAY) } });
  const c = await moderation.fileReport({ targetType: "account", targetId: target, targetLabel: "Synthetic", reason: "account_abuse", message: "Synthetic three", reporterUserId: old._id, reporterHash: "n3" });
  assert.equal(c.autoHold, true);
  await Case.updateOne({ _id: c.caseId }, { $set: { status: "dismissed", holdClearedAt: new Date() } });
  const d = await moderation.fileReport({ targetType: "account", targetId: target, targetLabel: "Synthetic", reason: "account_abuse", message: "Synthetic four", reporterUserId: old._id, reporterHash: "n4" });
  const e = await moderation.fileReport({ targetType: "account", targetId: target, targetLabel: "Synthetic", reason: "account_abuse", message: "Synthetic five", reporterHash: "n5" });
  assert.equal(d.autoHold || e.autoHold, false, "no automatic re-hold within 30 days of an admin clearing one");
});

test("H: notifications are private to each account", async () => {
  const one = await organizer("n1@example.test"), two = await organizer("n2@example.test");
  const notifications = require("../services/notifications");
  const note = await notifications.notify(one.user._id, { audience: "vendor", kind: "vendor_inquiry", title: "New inquiry" });
  assert.equal((await as(request(server).get("/api/notifications"), two.token)).body.notifications.length, 0);
  await as(request(server).post("/api/notifications/read"), two.token).send({ ids: [String(note._id)] });
  // The header bell's count is private too.
  assert.deepEqual((await as(request(server).get("/api/notifications/count"), one.token)).body, { unread: 1 });
  assert.deepEqual((await as(request(server).get("/api/notifications/count"), two.token)).body, { unread: 0 });
  assert.equal((await request(server).get("/api/notifications/count")).status, 401);
  const mine = await as(request(server).get("/api/notifications"), one.token);
  assert.equal(mine.body.unread, 1, "another account cannot mark it read");
  await as(request(server).put("/api/notifications/preferences"), one.token).send({ vendorInquiries: false });
  assert.deepEqual(await notifications.notify(one.user._id, { audience: "vendor", kind: "vendor_inquiry", title: "Muted" }), { skipped: "preference" });
  assert.equal((await as(request(server).get("/api/admin/notifications/history"), supportToken)).status, 403);
});

test("I: payments are read-only; refund reviews record decisions and are audited", async () => {
  const { user } = await organizer("payer@example.test");
  const { reference } = await publishedEvent(user, "Synthetic paid event");
  await Purchase.create({ workspaceId: new mongoose.Types.ObjectId(), userId: user._id, tier: "plus", amountKobo: 200000, currency: "NGN", pricingVersion: "synthetic", reference: `vowlink-event-${crypto.randomUUID()}`, email: user.email, status: "duplicate", providerStatus: "success" });
  const ledger = await as(request(server).get("/api/admin/payments"), supportToken);
  assert.equal(ledger.status, 200);
  assert.ok(ledger.body.payments.some((p) => p.reference === reference));
  const attention = await as(request(server).get("/api/admin/payments/attention"), supportToken);
  assert.ok(attention.body.problems.some((p) => p.issue === "Duplicate charge"));
  assert.equal((await as(request(server).post(`/api/admin/payments/${reference}/review`), supportToken).send({ action: "open", note: "x" })).status, 403, "support cannot record decisions");
  const opened = await as(request(server).post(`/api/admin/payments/${reference}/review`), superToken).send({ action: "open", note: "Synthetic refund request by email" });
  assert.equal(opened.status, 200);
  assert.equal(opened.body.payment.review.state, "open");
  assert.equal(opened.body.audit[0].action, "payment.open");
  const after = await Purchase.findOne({ reference }).lean();
  assert.equal(after.status, "success");
  assert.equal(after.amountKobo, 200000, "nothing about the payment itself changes");
});

test("J: the overview counts real records and says where they came from", async () => {
  const response = await as(request(server).get("/api/admin/overview"), supportToken).query({ range: "all" });
  assert.equal(response.status, 200);
  assert.equal(response.body.source.database, "vowlink_admin_integration");
  assert.equal(response.body.users.total, await User.countDocuments({}));
  assert.equal(response.body.events.total, await Workspace.countDocuments({ dataSource: "workspace" }));
  assert.ok(response.body.moderation.open >= 1);
});

test("K: original wedding admin still works under the new roles, with audit and a typed confirmation to delete", async () => {
  const couple = await User.create({ email: "couple@example.test", password: "x", partner1Name: "Synthetic", partner2Name: "Couple", tier: "free" });
  const list = await as(request(server).get("/api/super-admin/couples"), supportToken);
  assert.ok(list.body.some((c) => c.email === "couple@example.test"), "support can view couples and their plans");
  assert.equal((await as(request(server).put(`/api/super-admin/couples/tier/${couple._id}`), supportToken).send({ tier: "pro" })).status, 403);
  assert.equal((await as(request(server).put(`/api/super-admin/couples/tier/${couple._id}`), superToken).send({ tier: "pro" })).status, 200);
  const viaConsole = await as(request(server).put(`/api/admin/users/${couple._id}/legacy-tier`), superToken).send({ tier: "plus", reason: "Synthetic goodwill upgrade" });
  assert.equal(viaConsole.body.user.legacyWedding.tier, "plus");
  assert.equal(await Audit.countDocuments({ action: "user.legacy_tier", targetId: String(couple._id) }), 2);
  assert.equal((await as(request(server).delete(`/api/super-admin/couples/${couple._id}`), superToken).send({})).status, 400, "needs the email typed");
  assert.equal((await as(request(server).delete(`/api/super-admin/couples/${couple._id}`), moderatorToken).send({ confirmEmail: couple.email })).status, 403);
  assert.equal((await as(request(server).delete(`/api/super-admin/couples/${couple._id}`), superToken).send({ confirmEmail: couple.email })).status, 200);
  assert.equal(await Audit.countDocuments({ action: "user.delete_legacy", targetId: String(couple._id) }), 1);
});
