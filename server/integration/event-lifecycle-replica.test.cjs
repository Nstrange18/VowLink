// Real MongoDB (replica set) integration tests for the event lifecycle and retention policy (Milestone 6).
// Run from server/: node --test integration/event-lifecycle-replica.test.cjs
// No network: external TCP and fetch are blocked. All data is synthetic.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const net = require("node:net");
const http = require("node:http");

for (const key of Object.keys(process.env)) {
  if (!/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|HOME|NODE_TEST_CONTEXT)$/i.test(key)) delete process.env[key];
}
Object.assign(process.env, { NODE_ENV: "test", JWT_SECRET: crypto.randomBytes(32).toString("hex"), JWT_REFRESH_SECRET: crypto.randomBytes(32).toString("hex"),
  PUBLIC_SITE_URL: "https://vowlink.example", EVENT_WORKSPACE_INVITATIONS_ENABLED: "true", EMAIL_DELIVERY: "log" });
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
const express = require("express");
const request = require("supertest");
const { startLocalReplica } = require("../scripts/local-replica.cjs");
let replica, server, User, Workspace, Purchase, Entitlement, Invitation, RSVP, Notification, Case, Audit;
let superAdmin, superToken, supportToken;

const DAY = 24 * 60 * 60 * 1000;
const session = (user) => jwt.sign({ id: user._id, email: user.email, role: user.role || "user" }, process.env.JWT_SECRET, { expiresIn: "1h" });
const as = (req, token) => req.set("Authorization", `Bearer ${token}`);
const dateAgo = (days) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
const dateAhead = (days) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
let n = 0;
async function organizer() {
  n += 1;
  const user = await User.create({ email: `lifecycle-${n}@example.test`, password: "x", displayName: `Synthetic organizer ${n}`, accountMode: "events" });
  return { user, token: session(user) };
}
// A paid, published event on the given date, with one guest who has replied.
async function paidEvent(owner, eventDate, title = "Synthetic meetup") {
  const event = await Workspace.create({ ownerUserId: owner._id, type: "conference", setupState: "ready", shared: { title, eventDate, timezone: "Africa/Lagos", locationState: "to_be_announced" },
    host: { hostName: "Synthetic Co." }, invitationSettings: { template: "minimalist", accent: "#1f3a5f", message: "Join us.", published: true } });
  const reference = `vowlink-event-${crypto.randomUUID()}`;
  const purchase = await Purchase.create({ workspaceId: event._id, userId: owner._id, tier: "plus", amountKobo: 200000, currency: "NGN", pricingVersion: "synthetic", reference, email: owner.email, status: "success", paidAt: new Date() });
  await Entitlement.create({ workspaceId: event._id, userId: owner._id, tier: "plus", purchaseId: purchase._id, reference, pricingVersion: "synthetic", activatedAt: new Date() });
  const guest = await require("../services/workspaceInvitations").createGuest(owner._id, event._id, crypto.randomUUID(), { guestName: "Ada Synthetic", phoneNumber: "+2348000000001", email: "ada@example.test", allowedGuests: 2, category: "Friend" });
  await RSVP.create({ workspaceId: event._id, invitationId: guest.id, currentKey: `workspace:${guest.id}`, guestName: "Ada Synthetic", phone: "+2348000000001", guestEmail: "ada@example.test", attending: "Yes", numberOfGuests: 2, message: "Cannot wait", headcountConfirmed: true });
  return { event, token: guest.token, reference };
}
const reload = (event) => Workspace.findById(event._id);
const scan = (now) => require("../services/eventLifecycle").scan({ now: now || new Date() });

before(async () => {
  replica = await startLocalReplica({ database: "vowlink_lifecycle_integration" });
  await mongoose.connect(replica.uri, { serverSelectionTimeoutMS: 10000 });
  User = require("../models/User"); Workspace = require("../models/EventWorkspace"); Purchase = require("../models/EventPurchase"); Entitlement = require("../models/EventEntitlement");
  Invitation = require("../models/WorkspaceInvitation"); RSVP = require("../models/RSVP"); Notification = require("../models/Notification"); Case = require("../models/ModerationCase"); Audit = require("../models/AdminAuditLog");
  await Promise.all([User, Workspace, Purchase, Entitlement, Invitation, RSVP, Notification, Case, Audit].map((m) => m.init()));
  superAdmin = await User.create({ email: "owner@example.test", password: "x", displayName: "Synthetic owner", role: "admin", accountMode: "events", adminRoles: ["super_admin"] });
  const support = await User.create({ email: "support@example.test", password: "x", displayName: "Support", role: "admin", accountMode: "events", adminRoles: ["support"] });
  superToken = session(superAdmin); supportToken = session(support);
  const app = express();
  app.use(express.json());
  const admin = require("../routes/adminRoutes");
  app.use("/api/admin", admin.admin);
  app.use("/api/public-events", require("../routes/publicEventRoutes"));
  app.use("/api/events", require("../routes/eventRoutes"));
  server = http.createServer(app);
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
}, { timeout: 60000 });
after(async () => {
  try {
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect(); await replica?.stop();
    assert.equal(externalAttempts, 0, "No external service calls are permitted.");
  } finally { net.Socket.prototype.connect = originalConnect; globalThis.fetch = originalFetch; delete process.env.ALLOW_RETENTION_DELETION; }
});

test("A: postponing keeps guests informed and needs a new date or 'to be announced'", async () => {
  const { user, token } = await organizer();
  const { event, token: invite } = await paidEvent(user, dateAhead(20));
  const lc = () => as(request(server).get(`/api/events/${event._id}/lifecycle`), token);
  let current = (await lc()).body;
  assert.equal(current.lifecycle.state, "published");
  const put = (body) => as(request(server).put(`/api/events/${event._id}/lifecycle/status`), token).send({ revision: current.revision, ...body });
  assert.equal((await put({ status: "postponed" })).body.code, "NEW_DATE_REQUIRED");
  assert.equal((await put({ status: "postponed", eventDate: dateAgo(3) })).body.code, "DATE_IN_PAST");
  assert.equal((await put({ status: "postponed", dateToBeAnnounced: true, note: "Venue flooding" })).status, 200);
  current = (await lc()).body;
  assert.equal(current.lifecycle.state, "postponed");
  assert.equal(current.lifecycle.archiveAt, null, "a postponed event with no date never starts the retention clock");
  const view = await request(server).get(`/api/public-events/invitations/${invite}`);
  assert.equal(view.status, 200); assert.equal(view.body.lifecycle.state, "postponed"); assert.match(view.body.lifecycle.notice, /postponed/);
  assert.equal(view.body.closed, false, "guests can still reply to a postponed event");
  // New date: the old one is remembered and guests see a changed-date notice.
  const newDate = dateAhead(60);
  const moved = await put({ status: "active", eventDate: newDate });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  const saved = await reload(event);
  assert.equal(saved.shared.eventDate, newDate); assert.equal(saved.lifecycle.previousDate, dateAhead(20));
  // Stale revision is refused.
  assert.equal((await put({ status: "cancelled" })).status, 409);
});

test("B: cancelling closes replies, entry, payments and sends but keeps the notice visible", async () => {
  const { user, token } = await organizer();
  const { event, token: invite } = await paidEvent(user, dateAhead(10));
  const { revision } = (await as(request(server).get(`/api/events/${event._id}/lifecycle`), token)).body;
  const cancel = await as(request(server).put(`/api/events/${event._id}/lifecycle/status`), token).send({ revision, status: "cancelled", note: "Speaker unavailable" });
  assert.equal(cancel.status, 200); assert.equal(cancel.body.lifecycle.state, "cancelled");
  assert.ok(cancel.body.lifecycle.archiveAt, "cancelled events start the retention clock from the cancellation");
  const view = await request(server).get(`/api/public-events/invitations/${invite}`);
  assert.equal(view.status, 200); assert.equal(view.body.closed, true); assert.match(view.body.lifecycle.notice, /cancelled/);
  const reply = await request(server).post(`/api/public-events/invitations/${invite}/rsvp`).send({ guestName: "Ada", phone: "+2348000000001", attending: "Yes", numberOfGuests: 1 });
  assert.equal(reply.status, 403); assert.equal(reply.body.code, "RSVP_CLOSED");
  const guest = await Invitation.findOne({ workspaceId: event._id });
  const entry = await require("../services/workspaceCheckIn").ensureCheckInToken(guest);
  assert.equal((await request(server).get(`/api/public-events/check-in/${entry}`)).status, 404, "no event-day entry for a cancelled event");
  for (const path of ["payments", "whatsapp/packs", "whatsapp/batches"]) {
    const res = await as(request(server).post(`/api/events/${event._id}/${path}`), token).send({});
    assert.equal(res.body.code, "EVENT_CANCELLED", path);
  }
});

test("C: the job previews without writing, then archives reversibly and notifies once", async () => {
  const { user, token } = await organizer();
  const { event, token: invite, reference } = await paidEvent(user, dateAgo(40), "Synthetic summit 40 days ago");
  const preview = await scan();
  assert.ok(preview.steps.some((s) => s.eventId === String(event._id) && s.step === "archive"));
  assert.equal((await reload(event)).lifecycle?.archivedAt, undefined, "dry run changes nothing");
  assert.equal(await Notification.countDocuments({ userId: user._id }), 0);
  // Support can preview but not run.
  assert.equal((await as(request(server).get("/api/admin/lifecycle"), supportToken)).status, 200);
  assert.equal((await as(request(server).post("/api/admin/lifecycle/run"), supportToken)).status, 403);
  const run = await as(request(server).post("/api/admin/lifecycle/run"), superToken);
  assert.equal(run.status, 200); assert.ok(run.body.applied >= 1);
  assert.ok((await reload(event)).lifecycle.archivedAt);
  assert.equal((await reload(event)).lifecycle.archivedBy, "system");
  await as(request(server).post("/api/admin/lifecycle/run"), superToken);
  assert.equal(await Notification.countDocuments({ userId: user._id, title: "Your event was archived" }), 1, "notices are not repeated");
  assert.ok(await Audit.exists({ action: "lifecycle.run" }));
  // Archived: guest links close, the owner can read and export but not change anything.
  const closed = await request(server).get(`/api/public-events/invitations/${invite}`);
  assert.equal(closed.status, 410); assert.equal(closed.body.code, "EVENT_ENDED");
  assert.equal((await as(request(server).get(`/api/events/${event._id}/dashboard`), token)).status, 200);
  assert.equal((await as(request(server).post(`/api/events/${event._id}/guests`), token).send({ guestName: "Late", allowedGuests: 1 })).body.code, "EVENT_ARCHIVED");
  const exported = await as(request(server).get(`/api/events/${event._id}/lifecycle/export`), token);
  assert.equal(exported.status, 200); assert.match(exported.headers["content-disposition"], /attachment/);
  assert.equal(exported.body.guests[0].name, "Ada Synthetic"); assert.equal(exported.body.payments[0].reference, reference);
  // Restore: the next automatic archive waits 30 days.
  const restored = await as(request(server).post(`/api/events/${event._id}/lifecycle/restore`), token);
  assert.equal(restored.status, 200); assert.equal(restored.body.lifecycle.state, "completed");
  assert.ok(new Date(restored.body.lifecycle.archiveAt) > new Date(Date.now() + 29 * DAY));
  assert.ok(!(await scan()).steps.some((s) => s.eventId === String(event._id) && s.step === "archive"));
});

test("D: advance notices come before each step, and media steps only when there are photos", async () => {
  const { user } = await organizer();
  const { event: soon } = await paidEvent(user, dateAgo(25), "Ended 25 days ago");
  const { event: guestStep } = await paidEvent(user, dateAgo(80), "Ended 80 days ago");
  const steps = (await scan()).steps;
  const of = (event) => steps.filter((s) => s.eventId === String(event._id)).map((s) => s.step).sort();
  assert.deepEqual(of(soon), ["archive_notice"]);
  assert.deepEqual(of(guestStep), ["archive", "guest_data_notice"]);
  await Workspace.updateOne({ _id: guestStep._id }, { $set: { "gallery.photos": [{ url: "https://media.example/p.jpg", storageId: "synthetic/p", addedAt: new Date() }] } });
  const later = (await scan(new Date(Date.now() + 110 * DAY))).steps.filter((s) => s.eventId === String(guestStep._id)).map((s) => s.step).sort();
  assert.deepEqual(later, ["archive", "guest_data_cleanup_due", "media_cleanup_due"]);
  // Simulated preview through the admin API.
  const simulated = await as(request(server).get(`/api/admin/lifecycle?at=${dateAhead(110)}`), superToken);
  assert.equal(simulated.body.mode, "dry_run"); assert.ok(simulated.body.counts.media_cleanup_due >= 1);
});

test("E: irreversible cleanup refuses unless explicitly enabled, never in production, and keeps payment records", async () => {
  const { user, token } = await organizer();
  const { event, reference } = await paidEvent(user, dateAgo(100), "Ended 100 days ago");
  const lifecycle = require("../services/eventLifecycle");
  await assert.rejects(lifecycle.clearGuestData(event._id), { code: "RETENTION_DELETION_DISABLED" });
  const viaApi = await as(request(server).post(`/api/admin/events/${event._id}/cleanup`), superToken).send({ kind: "guest_data", confirm: "REMOVE" });
  assert.equal(viaApi.status, 403); assert.equal(viaApi.body.code, "RETENTION_DELETION_DISABLED");
  assert.equal((await as(request(server).post(`/api/admin/events/${event._id}/cleanup`), supportToken).send({ kind: "guest_data", confirm: "REMOVE" })).status, 403);
  process.env.ALLOW_RETENTION_DELETION = "true";
  process.env.NODE_ENV = "production";
  try { await assert.rejects(lifecycle.clearGuestData(event._id), { code: "RETENTION_DELETION_DISABLED" }, "production always refuses"); }
  finally { process.env.NODE_ENV = "test"; }
  await assert.rejects(lifecycle.clearGuestData(event._id), { code: "EVENT_NOT_ARCHIVED" });
  await as(request(server).post(`/api/admin/lifecycle/run`), superToken);
  const preview = (await as(request(server).get(`/api/admin/events/${event._id}/cleanup`), superToken)).body;
  assert.equal(preview.guests, 1); assert.ok(preview.keeps.some((k) => /Payment records/.test(k)));
  assert.equal((await as(request(server).post(`/api/admin/events/${event._id}/cleanup`), superToken).send({ kind: "guest_data" })).status, 400, "typed confirmation required");
  const done = await as(request(server).post(`/api/admin/events/${event._id}/cleanup`), superToken).send({ kind: "guest_data", confirm: "REMOVE" });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  delete process.env.ALLOW_RETENTION_DELETION;
  const guest = await Invitation.findOne({ workspaceId: event._id });
  assert.equal(guest.guestName, "Guest 1"); assert.equal(guest.phoneNumber, ""); assert.equal(guest.email, ""); assert.equal(guest.allowedGuests, 2);
  const reply = await RSVP.findOne({ workspaceId: event._id });
  if (reply) { assert.equal(reply.guestEmail, ""); assert.equal(reply.attending, "Yes"); }
  assert.ok(await Purchase.exists({ reference, status: "success" }), "payment records are kept");
  assert.ok(await Entitlement.exists({ workspaceId: event._id }));
  assert.equal((await as(request(server).post(`/api/events/${event._id}/lifecycle/restore`), token)).body.code, "GUEST_DATA_CLEARED");
  assert.ok(await Audit.exists({ action: "event.cleanup_guest_data", targetId: String(event._id) }));
});

test("F: open reports put retention on hold; deletion requests reach admins and can be withdrawn", async () => {
  const { user, token } = await organizer();
  const { event } = await paidEvent(user, dateAgo(95), "Reported and ended");
  await Case.create({ targetType: "event", targetId: event._id, targetLabel: "Reported and ended", category: "spam_event", severity: "medium", status: "open", reports: [], history: [] });
  const due = (await scan()).steps.find((s) => s.eventId === String(event._id) && s.step === "guest_data_cleanup_due");
  assert.equal(due.onHold, true);
  const ask = await as(request(server).post(`/api/events/${event._id}/lifecycle/deletion-request`), token).send({ note: "Please remove our guest list early." });
  assert.equal(ask.status, 200); assert.ok(ask.body.lifecycle.deletionRequestedAt);
  assert.ok(await Notification.exists({ userId: superAdmin._id, title: "Event deletion requested" }));
  assert.ok((await scan()).steps.some((s) => s.eventId === String(event._id) && s.step === "deletion_requested"));
  assert.equal((await as(request(server).post(`/api/events/${event._id}/lifecycle/deletion-request`), token).send({})).status, 409);
  assert.equal((await as(request(server).delete(`/api/events/${event._id}/lifecycle/deletion-request`), token)).status, 200);
  const detail = (await as(request(server).get(`/api/admin/events/${event._id}`), superToken)).body;
  assert.equal(detail.event.retention.deletionRequestedAt, null);
});

test("G: repeating an event creates a separate draft occurrence without guests or a plan", async () => {
  const { user, token } = await organizer();
  const { event } = await paidEvent(user, dateAgo(5), "Monthly synthetic meetup");
  assert.equal((await as(request(server).post(`/api/events/${event._id}/lifecycle/repeat`), token).send({ eventDate: dateAgo(1) })).body.code, "DATE_IN_PAST");
  const next = await as(request(server).post(`/api/events/${event._id}/lifecycle/repeat`), token).send({ eventDate: dateAhead(25) });
  assert.equal(next.status, 201, JSON.stringify(next.body));
  const copy = await Workspace.findById(next.body.event.id);
  assert.equal(copy.setupState, "draft"); assert.equal(copy.invitationSettings.published, false);
  assert.equal(String(copy.lifecycle.seriesId), String(event._id)); assert.equal(String(copy.lifecycle.occurrenceOf), String(event._id));
  assert.equal(await Invitation.countDocuments({ workspaceId: copy._id }), 0);
  assert.equal(await Entitlement.countDocuments({ workspaceId: copy._id }), 0, "each occurrence pays for itself");
  assert.equal(String((await reload(event)).lifecycle.seriesId), String(event._id));
});

test("H: organizers cannot see or change another organizer's event lifecycle", async () => {
  const a = await organizer(); const b = await organizer();
  const { event } = await paidEvent(a.user, dateAgo(40));
  for (const [method, path] of [["get", "lifecycle"], ["get", "lifecycle/export"], ["post", "lifecycle/archive"], ["post", "lifecycle/deletion-request"], ["post", "lifecycle/repeat"]]) {
    const res = await as(request(server)[method](`/api/events/${event._id}/${path}`), b.token).send({ eventDate: dateAhead(10) });
    assert.equal(res.status, 404, `${method} ${path}`);
  }
  // The owner can archive a completed event themselves.
  const archived = await as(request(server).post(`/api/events/${event._id}/lifecycle/archive`), a.token);
  assert.equal(archived.status, 200); assert.equal(archived.body.lifecycle.archivedBy, "owner");
  const { event: upcoming } = await paidEvent(a.user, dateAhead(30));
  assert.equal((await as(request(server).post(`/api/events/${upcoming._id}/lifecycle/archive`), a.token)).body.code, "EVENT_NOT_OVER");
});
