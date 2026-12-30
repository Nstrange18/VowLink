// Opt-in real MongoDB integration tests for Phase 4B event features.
// Run from server/: node --test integration/event-features-replica.test.cjs
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const net = require("node:net");
const http = require("node:http");

for (const key of Object.keys(process.env)) {
  if (!/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|HOME|NODE_TEST_CONTEXT)$/i.test(key)) delete process.env[key];
}
Object.assign(process.env, { NODE_ENV: "test", JWT_SECRET: crypto.randomBytes(32).toString("hex"), JWT_REFRESH_SECRET: crypto.randomBytes(32).toString("hex"),
  EVENT_WORKSPACE_INVITATIONS_ENABLED: "true" });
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
let replica, server, User, Workspace, WorkspaceInvitation, Invitation, RSVP, invitations;
const stored = [], destroyed = [];
// A real photo-sized PNG: gallery uploads are decoded and optimized, so the bytes must be an image.
let PNG;
// Synthetic activation: the same records a verified payment creates.
async function grant(event, tier) {
  const EventPurchase = require("../models/EventPurchase"), EventEntitlement = require("../models/EventEntitlement");
  const reference = `vowlink-event-${crypto.randomUUID()}`;
  const purchase = await EventPurchase.create({ workspaceId: event._id, userId: event.ownerUserId, tier, amountKobo: 100, pricingVersion: "synthetic", reference, email: "synthetic@example.test", currency: "NGN", status: "success" });
  await EventEntitlement.create({ workspaceId: event._id, userId: event.ownerUserId, tier, purchaseId: purchase._id, reference, pricingVersion: "synthetic", activatedAt: new Date() });
}
const session = (user) => jwt.sign({ id: user._id, email: user.email, role: "user", accountMode: "events" }, process.env.JWT_SECRET, { expiresIn: "1h" });
const as = (req, token) => req.set("Authorization", `Bearer ${token}`);
const PRIVATE = /ownerUserId|userId|workspaceId|storageId|creationKey|checkInPinHash|guestEmail|phone|"_id"|wishStatus|revision/;

async function owner(email) {
  const user = await User.create({ email, password: "synthetic-hash", displayName: "Synthetic owner", accountMode: "events" });
  return { user, token: session(user) };
}
async function readyEvent(user, type, title = `Synthetic ${type}`, tier = "pro") {
  const event = await Workspace.create({ ownerUserId: user._id, type, setupState: "ready", shared: { title, eventDate: "2031-07-02", timezone: "Africa/Lagos", locationState: "to_be_announced" },
    ...(type === "wedding" ? { wedding: { partner1Name: "Ada", partner2Name: "Tobi" } } : type === "birthday" ? { birthday: { honoreeName: "Robin", organizerName: "Pat" } } : { host: { hostName: "Northline Labs", ...(type === "custom" ? { customCategory: "Book club" } : {}) } }),
    invitationSettings: { template: "minimalist", accent: "#96702e", message: "Celebrate with us.", published: true } });
  if (tier) await grant(event, tier);
  return event;
}
const addGuest = (user, event, guestName = "Synthetic guest", allowedGuests = 3) =>
  invitations.createGuest(String(user._id), String(event._id), crypto.randomUUID(), { guestName, allowedGuests, category: "Friend" });
const rsvp = (guest, attending = "Yes", numberOfGuests = 2, message = "") =>
  invitations.respond(guest.token, { guestName: "Typed Name", phone: "07000000001", attending, numberOfGuests, message });
const revisionOf = async (event) => (await Workspace.findById(event._id)).__v;

before(async () => {
  replica = await startLocalReplica({ database: "vowlink_event_features_integration" });
  PNG = `data:image/png;base64,${(await require("sharp")({ create: { width: 480, height: 360, channels: 3, background: { r: 150, g: 112, b: 46 } } }).png().toBuffer()).toString("base64")}`;
  await mongoose.connect(replica.uri, { serverSelectionTimeoutMS: 10000 });
  User = require("../models/User"); Workspace = require("../models/EventWorkspace"); WorkspaceInvitation = require("../models/WorkspaceInvitation");
  Invitation = require("../models/Invitation"); RSVP = require("../models/RSVP"); invitations = require("../services/workspaceInvitations");
  await Promise.all([User.init(), Workspace.init(), WorkspaceInvitation.init(), Invitation.init(), RSVP.init()]);
  require("../services/mediaStorage").setMediaStorage({
    async upload(dataUri, { folder }) { const id = `${folder}/${crypto.randomUUID()}.${/^data:(?:image|audio)\/(\w+);/.exec(dataUri)[1]}`; stored.push(id); return { url: `https://res.cloudinary.com/synthetic/image/upload/${id}`, storageId: id }; },
    async destroy(id) { destroyed.push(id); },
  });
  const app = express(); app.use(express.json({ limit: "8mb" }));
  app.use("/events", require("../routes/eventRoutes"));
  app.use("/public-events", require("../routes/publicEventRoutes"));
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

test("schedule and FAQ are owner-scoped, validated, revisioned and shown on the right public invitation only", async () => {
  const { user, token } = await owner("content-owner@example.test");
  const other = await owner("content-other@example.test");
  const wedding = await readyEvent(user, "wedding"), birthday = await readyEvent(user, "birthday");
  const schedule = [{ title: "Church ceremony", startTime: "10:00", endTime: "11:30", location: "Synthetic chapel", description: "Please be seated by 9:45." }, { title: "Reception", startTime: "13:00" }];
  let response = await as(request(server).put(`/events/${wedding._id}/schedule`), token).send({ revision: wedding.__v, items: schedule });
  assert.equal(response.status, 200); assert.equal(response.body.content.schedule[0].title, "Church ceremony"); assert.equal(response.body.content.schedule[1].location, "");
  // Stale revision is a conflict; wrong owner and malformed items fail closed.
  assert.equal((await as(request(server).put(`/events/${wedding._id}/schedule`), token).send({ revision: wedding.__v, items: [] })).status, 409);
  assert.equal((await as(request(server).put(`/events/${wedding._id}/schedule`), other.token).send({ revision: await revisionOf(wedding), items: [] })).status, 404);
  for (const items of [[{ title: "", startTime: "10:00" }], [{ title: "x", startTime: "25:00" }], [{ title: "x", startTime: "10:00", extra: 1 }], Array.from({ length: 21 }, () => ({ title: "x", startTime: "10:00" }))]) {
    assert.equal((await as(request(server).put(`/events/${wedding._id}/schedule`), token).send({ revision: await revisionOf(wedding), items })).status, 400);
  }
  response = await as(request(server).put(`/events/${birthday._id}/schedule`), token).send({ revision: birthday.__v, items: [{ title: "Cake and candles", startTime: "16:00" }] });
  assert.equal(response.status, 200);
  response = await as(request(server).put(`/events/${birthday._id}/faq`), token).send({ revision: await revisionOf(birthday), enabled: true, items: [{ question: "Gifts?", answer: "Your presence is enough." }] });
  assert.equal(response.status, 200); assert.equal(response.body.content.faq.items.length, 1);
  assert.equal((await as(request(server).put(`/events/${birthday._id}/faq`), token).send({ revision: await revisionOf(birthday), enabled: true, items: Array.from({ length: 11 }, () => ({ question: "q", answer: "a" })) })).status, 400);
  assert.equal((await as(request(server).put(`/events/${birthday._id}/faq`), token).send({ revision: await revisionOf(birthday), enabled: true, items: [] })).status, 400);
  // Drafts cannot open content tools.
  const draft = await Workspace.create({ ownerUserId: user._id, type: "birthday", shared: { title: "Draft" } });
  assert.equal((await as(request(server).put(`/events/${draft._id}/schedule`), token).send({ revision: 0, items: [] })).status, 409);

  const weddingGuest = await addGuest(user, wedding), birthdayGuest = await addGuest(user, birthday);
  const weddingPublic = (await request(server).get(`/public-events/invitations/${weddingGuest.token}`)).body;
  const birthdayPublic = (await request(server).get(`/public-events/invitations/${birthdayGuest.token}`)).body;
  assert.deepEqual(weddingPublic.content.schedule.map((item) => item.title), ["Church ceremony", "Reception"]);
  assert.equal(weddingPublic.content.faq, null);
  assert.deepEqual(birthdayPublic.content.schedule.map((item) => item.title), ["Cake and candles"]);
  assert.equal(birthdayPublic.content.faq.items[0].question, "Gifts?");
  assert.deepEqual(birthdayPublic.content.gallery, []); assert.equal(birthdayPublic.entry, null);
  assert.ok(!PRIVATE.test(JSON.stringify(weddingPublic.content)), JSON.stringify(weddingPublic.content));
  // Disabling the FAQ removes it publicly but keeps the saved questions.
  response = await as(request(server).put(`/events/${birthday._id}/faq`), token).send({ revision: await revisionOf(birthday), enabled: false, items: [{ question: "Gifts?", answer: "Your presence is enough." }] });
  assert.equal(response.body.content.faq.items.length, 1);
  assert.equal((await request(server).get(`/public-events/invitations/${birthdayGuest.token}`)).body.content.faq, null);
});

test("wishes are moderated, shown under the organizer's guest name, reset on edits and isolated per event", async () => {
  const { user, token } = await owner("wish-owner@example.test");
  const event = await readyEvent(user, "birthday"), sibling = await readyEvent(user, "wedding");
  const first = await addGuest(user, event, "Guest One"), second = await addGuest(user, event, "Guest Two"), siblingGuest = await addGuest(user, sibling, "Sibling guest");
  await rsvp(first, "Yes", 1, "Happy birthday, Robin!"); await rsvp(second, "No", 0, "Sorry to miss it."); await rsvp(siblingGuest, "Yes", 1, "Wrong event wish");
  let publicView = (await request(server).get(`/public-events/invitations/${first.token}`)).body;
  assert.equal(publicView.content.wishes, null, "wish wall is off by default");
  let response = await as(request(server).put(`/events/${event._id}/wishes/settings`), token).send({ revision: await revisionOf(event), enabled: true, requireApproval: true });
  assert.equal(response.status, 200);
  publicView = (await request(server).get(`/public-events/invitations/${first.token}`)).body;
  assert.deepEqual(publicView.content.wishes, [], "pending wishes stay private");
  const list = (await as(request(server).get(`/events/${event._id}/wishes`), token)).body.wishes;
  assert.deepEqual(list.map((wish) => wish.guestName).sort(), ["Guest One", "Guest Two"]);
  assert.ok(list.every((wish) => wish.status === "pending"));
  const one = list.find((wish) => wish.guestName === "Guest One");
  // Another event's owner route cannot moderate this wish.
  assert.equal((await as(request(server).patch(`/events/${sibling._id}/wishes/${one.id}`), token).send({ status: "approved" })).status, 404);
  assert.equal((await as(request(server).patch(`/events/${event._id}/wishes/${one.id}`), token).send({ status: "approved" })).status, 200);
  publicView = (await request(server).get(`/public-events/invitations/${second.token}`)).body;
  assert.deepEqual(publicView.content.wishes.map(({ guestName, message }) => ({ guestName, message })), [{ guestName: "Guest One", message: "Happy birthday, Robin!" }]);
  assert.ok(!JSON.stringify(publicView).includes("Typed Name") && !JSON.stringify(publicView).includes("Wrong event wish"));
  // Editing the message sends it back to moderation; unchanged resubmission keeps approval.
  await rsvp(first, "Yes", 1, "Happy birthday, Robin!");
  assert.equal((await request(server).get(`/public-events/invitations/${second.token}`)).body.content.wishes.length, 1);
  await rsvp(first, "Yes", 1, "Edited after approval");
  assert.equal((await request(server).get(`/public-events/invitations/${second.token}`)).body.content.wishes.length, 0);
  // Without approval, everything except hidden wishes appears.
  await as(request(server).put(`/events/${event._id}/wishes/settings`), token).send({ revision: await revisionOf(event), enabled: true, requireApproval: false });
  const two = (await as(request(server).get(`/events/${event._id}/wishes`), token)).body.wishes.find((wish) => wish.guestName === "Guest Two");
  await as(request(server).patch(`/events/${event._id}/wishes/${two.id}`), token).send({ status: "hidden" });
  publicView = (await request(server).get(`/public-events/invitations/${first.token}`)).body;
  assert.deepEqual(publicView.content.wishes.map((wish) => wish.guestName), ["Guest One"]);
  // Removing takes a wish off the wall without deleting the reply; restoring brings it back.
  const oneAgain = (await as(request(server).get(`/events/${event._id}/wishes`), token)).body.wishes.find((wish) => wish.guestName === "Guest One");
  assert.equal((await as(request(server).patch(`/events/${event._id}/wishes/${oneAgain.id}`), token).send({ status: "removed" })).status, 200);
  assert.deepEqual((await request(server).get(`/public-events/invitations/${first.token}`)).body.content.wishes, []);
  assert.equal((await RSVP.findById(oneAgain.id)).message, "Edited after approval");
  assert.equal((await as(request(server).patch(`/events/${event._id}/wishes/${oneAgain.id}`), token).send({ status: "deleted" })).status, 400);
  assert.equal((await as(request(server).patch(`/events/${event._id}/wishes/${oneAgain.id}`), token).send({ status: "pending" })).status, 200);
  assert.deepEqual((await request(server).get(`/public-events/invitations/${first.token}`)).body.content.wishes.map((wish) => wish.guestName), ["Guest One"]);
  // Revoking a guest removes their wish everywhere.
  const guestDoc = await WorkspaceInvitation.findById(first.id);
  await invitations.editGuest(String(user._id), String(event._id), first.id, { revision: guestDoc.__v }, true);
  assert.equal((await as(request(server).get(`/events/${event._id}/wishes`), token)).body.wishes.some((wish) => wish.guestName === "Guest One"), false);
});

test("gallery stays gated without an entitlement and validates, limits and cleans up uploads in synthetic QA", async () => {
  const { user, token } = await owner("gallery-owner@example.test");
  const other = await owner("gallery-other@example.test");
  const event = await readyEvent(user, "wedding");
  let response;
  // Unpaid events have no gallery; Classic is capped at 3 photos and Plus at 10 (December 2026).
  const locked = await readyEvent(user, "birthday", "Locked gallery", null);
  response = await as(request(server).post(`/events/${locked._id}/gallery`), token).send({ image: PNG });
  assert.equal(response.status, 403); assert.equal(response.body.code, "FEATURE_NOT_AVAILABLE");
  assert.equal(stored.length, 0);
  const classic = await readyEvent(user, "birthday", "Classic gallery", "free");
  const classicResults = await Promise.all(Array.from({ length: 5 }, () => as(request(server).post(`/events/${classic._id}/gallery`), token).send({ image: PNG })));
  assert.equal(classicResults.filter((r) => r.status === 201).length, 3);
  const plus = await readyEvent(user, "birthday", "Plus gallery", "plus");
  const plusResults = await Promise.all(Array.from({ length: 12 }, () => as(request(server).post(`/events/${plus._id}/gallery`), token).send({ image: PNG })));
  assert.equal(plusResults.filter((r) => r.status === 201).length, 10);
  assert.equal(stored.length - destroyed.length, 13, "Classic and Plus over-limit uploads are removed from storage");
  // Stored photos are optimized WebP, not the uploaded PNG.
  assert.ok(stored.every((id) => id.endsWith(".webp")), JSON.stringify(stored.slice(0, 2)));
  const baseline = stored.length, kept = stored.length - destroyed.length;
  {
    for (const image of ["data:image/gif;base64,R0lGODlh", `data:image/jpeg;base64,${Buffer.from("not an image").toString("base64")}`, "https://example.test/x.png"]) {
      assert.equal((await as(request(server).post(`/events/${event._id}/gallery`), token).send({ image })).status, 400);
    }
    assert.equal((await as(request(server).post(`/events/${event._id}/gallery`), other.token).send({ image: PNG })).status, 404);
    assert.equal(stored.length, baseline, "rejected uploads never reach storage");
    const results = await Promise.all(Array.from({ length: 28 }, () => as(request(server).post(`/events/${event._id}/gallery`), token).send({ image: PNG })));
    assert.equal(results.filter((r) => r.status === 201).length, 25);
    assert.ok(results.filter((r) => r.status !== 201).every((r) => r.status === 409));
    const saved = await Workspace.findById(event._id);
    assert.equal(saved.gallery.photos.length, 25);
    assert.equal(stored.length - destroyed.length - kept, 25, "over-limit uploads are removed from storage");
    const guest = await addGuest(user, event);
    const publicGallery = (await request(server).get(`/public-events/invitations/${guest.token}`)).body.content.gallery;
    assert.equal(publicGallery.length, 25); assert.deepEqual(Object.keys(publicGallery[0]), ["url", "caption"]);
    const photo = saved.gallery.photos[0];
    assert.equal((await as(request(server).delete(`/events/${event._id}/gallery/${photo._id}`), other.token)).status, 404);
    response = await as(request(server).delete(`/events/${event._id}/gallery/${photo._id}`), token);
    assert.equal(response.status, 200); assert.equal(response.body.content.gallery.photos.length, 24);
    assert.equal(destroyed.at(-1), photo.storageId);
  }
});

test("Gallery & Memories: headings by event type, captions, order, layout, visibility and replacement", async () => {
  const { user, token } = await owner("memories-owner@example.test");
  const other = await owner("memories-other@example.test");
  const headings = { wedding: "Our Memories", birthday: "Through the Years", conference: "Event Highlights", custom: "Gallery" };
  for (const [type, heading] of Object.entries(headings)) {
    const typed = await readyEvent(user, type, `${type} memories`, "plus");
    const content = (await as(request(server).get(`/events/${typed._id}/content`), token)).body.content.gallery;
    assert.equal(content.defaultHeading, heading, type); assert.equal(content.layout, "slideshow"); assert.equal(content.visible, true);
  }
  const event = await readyEvent(user, "birthday", "Memories", "pro");
  for (let i = 0; i < 3; i += 1) assert.equal((await as(request(server).post(`/events/${event._id}/gallery`), token).send({ image: PNG })).status, 201);
  let content = (await as(request(server).get(`/events/${event._id}/content`), token)).body;
  const ids = content.content.gallery.photos.map((photo) => photo.id);
  const save = (body, as2 = token) => as(request(server).put(`/events/${event._id}/gallery`), as2).send({ revision: content.event.revision, ...body });
  // A stale order (missing or unknown photos) is refused; another account cannot save.
  assert.equal((await save({ order: ids.slice(0, 2) })).status, 409);
  assert.equal((await save({ order: [...ids.slice(0, 2), "64b000000000000000000000"] })).status, 409);
  assert.equal((await save({ layout: "carousel" })).status, 400);
  assert.equal((await save({ heading: "x".repeat(61) })).status, 400);
  assert.equal((await save({ storageId: "evil" })).status, 400);
  assert.equal((await save({ layout: "grid" }, other.token)).status, 404);
  const saved = await save({ visible: true, heading: "Thirty years of Robin", subheading: "From the first steps", layout: "masonry", order: [ids[2], ids[0], ids[1]], captions: { [ids[2]]: "Lagos, 1996", [ids[0]]: "  " } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const gallery = saved.body.content.gallery;
  assert.deepEqual(gallery.photos.map((photo) => photo.id), [ids[2], ids[0], ids[1]]);
  assert.equal(gallery.photos[0].caption, "Lagos, 1996"); assert.equal(gallery.photos[1].caption, "");
  assert.equal(gallery.heading, "Thirty years of Robin"); assert.equal(gallery.layout, "masonry");
  const guest = await addGuest(user, event);
  let guestView = (await request(server).get(`/public-events/invitations/${guest.token}`)).body.content;
  assert.deepEqual(guestView.gallerySection, { heading: "Thirty years of Robin", subheading: "From the first steps", layout: "masonry" });
  assert.equal(guestView.gallery[0].caption, "Lagos, 1996"); assert.equal(guestView.gallery.length, 3);
  // Replacing keeps the place and caption and removes the old file; another account cannot.
  const before = (await Workspace.findById(event._id)).gallery.photos[0];
  assert.equal((await as(request(server).put(`/events/${event._id}/gallery/${before._id}/image`), other.token).send({ image: PNG })).status, 404);
  const replaced = await as(request(server).put(`/events/${event._id}/gallery/${before._id}/image`), token).send({ image: PNG });
  assert.equal(replaced.status, 200, JSON.stringify(replaced.body));
  const after = (await Workspace.findById(event._id)).gallery.photos[0];
  assert.equal(String(after._id), String(before._id)); assert.equal(after.caption, "Lagos, 1996"); assert.notEqual(after.storageId, before.storageId);
  assert.equal(destroyed.at(-1), before.storageId);
  // Hiding the section removes it from the guest page but keeps the photos.
  content = (await as(request(server).get(`/events/${event._id}/content`), token)).body;
  assert.equal((await save({ visible: false })).status, 200);
  guestView = (await request(server).get(`/public-events/invitations/${guest.token}`)).body.content;
  assert.deepEqual(guestView.gallery, []);
  assert.equal((await Workspace.findById(event._id)).gallery.photos.length, 3);
});

test("event check-in enforces entitlement, RSVP eligibility, PIN authority and duplicate prevention", async () => {
  const { user, token } = await owner("checkin-owner@example.test");
  const other = await owner("checkin-other@example.test");
  const event = await readyEvent(user, "wedding"), foreign = await readyEvent(other.user, "birthday");
  const guest = await addGuest(user, event, "Entry Guest", 3), pending = await addGuest(user, event, "No Reply"), declined = await addGuest(user, event, "Declined");
  await rsvp(guest, "Yes", 2); await rsvp(declined, "No", 0);
  // Classic events have no check-in, so no entry pass is issued.
  const classic = await readyEvent(user, "birthday", "Classic party", "free");
  const classicGuest = await addGuest(user, classic); await rsvp(classicGuest, "Yes", 1);
  assert.equal((await request(server).get(`/public-events/invitations/${classicGuest.token}`)).body.entry, null);
  assert.equal((await as(request(server).get(`/events/${classic._id}/check-in`), token)).status, 403);
  {
    const entry = (await request(server).get(`/public-events/invitations/${guest.token}`)).body.entry;
    assert.match(entry.token, /^[a-f0-9]{48}$/); assert.equal(entry.checkedIn, false);
    assert.equal((await request(server).get(`/public-events/invitations/${pending.token}`)).body.entry, null);
    const summary = (await as(request(server).get(`/events/${event._id}/check-in`), token)).body;
    assert.equal(summary.pinEnabled, false); assert.equal(summary.guests.find((g) => g.guestName === "Entry Guest").checkInToken, entry.token);
    assert.equal(summary.guests.find((g) => g.guestName === "No Reply").checkInToken, null);
    assert.equal((await as(request(server).get(`/events/${event._id}/check-in`), other.token)).status, 404);
    // Preview is a capability; it reveals no contacts.
    const preview = await request(server).get(`/public-events/check-in/${entry.token}`);
    assert.equal(preview.status, 200); assert.equal(preview.body.guest.confirmedGuests, 2); assert.ok(!PRIVATE.test(JSON.stringify(preview.body)));
    assert.equal((await request(server).get(`/public-events/check-in/${"0".repeat(48)}`)).status, 404);
    // Anonymous and foreign-owner scans cannot check in.
    assert.equal((await request(server).post(`/public-events/check-in/${entry.token}`).send({})).status, 403);
    assert.equal((await as(request(server).post(`/public-events/check-in/${entry.token}`), other.token).send({})).status, 403);
    assert.equal((await request(server).post(`/public-events/check-in/${entry.token}/access`).send({ pin: "1234" })).status, 403, "no PIN configured");
    assert.equal((await as(request(server).put(`/events/${event._id}/check-in/pin`), token).send({ pin: "12" })).status, 400);
    assert.equal((await as(request(server).put(`/events/${event._id}/check-in/pin`), token).send({ pin: "482913" })).status, 200);
    assert.equal((await request(server).post(`/public-events/check-in/${entry.token}/access`).send({ pin: "000000" })).status, 403);
    const access = await request(server).post(`/public-events/check-in/${entry.token}/access`).send({ pin: "482913" });
    assert.equal(access.status, 200);
    // Five ushers scanning at once produce exactly one entry.
    const scans = await Promise.all(Array.from({ length: 5 }, () => request(server).post(`/public-events/check-in/${entry.token}`).send({ accessToken: access.body.accessToken })));
    assert.ok(scans.every((scan) => scan.status === 200), JSON.stringify(scans.map((scan) => scan.body)));
    assert.equal(scans.filter((scan) => !scan.body.duplicate).length, 1);
    const stored = await WorkspaceInvitation.findById(guest.id);
    assert.equal(stored.checkedIn, true); assert.equal(stored.checkedInVia, "pin"); assert.equal(stored.checkInHistory.length, 1);
    let dashboard = (await as(request(server).get(`/events/${event._id}/dashboard`), token)).body;
    assert.equal(dashboard.counts.checkedIn, 1); assert.equal(dashboard.counts.checkedInPeople, 2);
    // Ineligible guests are refused by owner and staff.
    assert.equal((await as(request(server).post(`/events/${event._id}/check-in/${pending.id}`), token)).status, 409);
    assert.equal((await request(server).post(`/public-events/check-in-staff/${declined.id}`).send({ accessToken: access.body.accessToken })).status, 409);
    // Staff search is scoped to the PIN's event: foreign guest IDs are not found.
    const foreignGuest = await addGuest(other.user, foreign);
    assert.equal((await request(server).post(`/public-events/check-in-staff/${foreignGuest.id}`).send({ accessToken: access.body.accessToken })).status, 404);
    const search = await request(server).post("/public-events/check-in-staff/search").send({ accessToken: access.body.accessToken, query: "entry" });
    assert.deepEqual(search.body.guests.map((g) => g.guestName), ["Entry Guest"]);
    assert.ok(!PRIVATE.test(JSON.stringify(search.body.guests.map(({ id, ...rest }) => rest))));
    // Owner undo, then owner check-in through the dashboard.
    assert.equal((await as(request(server).post(`/events/${event._id}/check-in/${guest.id}/undo`), token)).body.guest.checkedIn, false);
    assert.equal((await as(request(server).post(`/events/${event._id}/check-in/${guest.id}`), token)).body.guest.checkedIn, true);
    // A new PIN revokes previously issued usher tokens.
    await as(request(server).put(`/events/${event._id}/check-in/pin`), token).send({ pin: "771100" });
    assert.equal((await request(server).post("/public-events/check-in-staff/search").send({ accessToken: access.body.accessToken })).status, 403);
    // A legacy wedding check-in token is not accepted by the workspace endpoint.
    const legacyOwner = await User.create({ email: "legacy-checkin@example.test", password: "x", partner1Name: "Legacy", partner2Name: "Pair", tier: "pro" });
    const legacy = await Invitation.create({ userId: legacyOwner._id, guestName: "Legacy guest", slug: "legacy-check-in-guest", greeting: "Hi", customMessage: "Join", checkInToken: crypto.randomBytes(24).toString("hex") });
    assert.equal((await request(server).get(`/public-events/check-in/${legacy.checkInToken}`)).status, 404);
    // Revoked guests lose their entry QR.
    const doc = await WorkspaceInvitation.findById(guest.id);
    await invitations.editGuest(String(user._id), String(event._id), guest.id, { revision: doc.__v }, true);
    assert.equal((await request(server).get(`/public-events/check-in/${entry.token}`)).status, 404);
    dashboard = (await as(request(server).get(`/events/${event._id}/dashboard`), token)).body;
    assert.equal(dashboard.counts.checkedIn, 0);
  }
});

test("organizer check-in mode: the organizer's own session scans passes, recorded apart from ushers, never across events", async () => {
  const { user, token } = await owner("checkin-mode-owner@example.test");
  const conference = await readyEvent(user, "conference"), party = await readyEvent(user, "custom", "Second event", "plus");
  const guestA = await addGuest(user, conference, "Door Guest", 3), guestB = await addGuest(user, conference, "Usher Guest", 2), partyGuest = await addGuest(user, party, "Party Guest", 2);
  await rsvp(guestA, "Yes", 3); await rsvp(guestB, "Yes", 1); await rsvp(partyGuest, "Yes", 2);
  const pass = async (guest) => (await request(server).get(`/public-events/invitations/${guest.token}`)).body.entry.token;
  const [passA, passB, partyPass] = await Promise.all([pass(guestA), pass(guestB), pass(partyGuest)]);
  // Scanning in check-in mode for the conference: a pass for the organizer's other event is refused.
  const cross = await as(request(server).post(`/public-events/check-in/${partyPass}`), token).send({ event: String(conference._id) });
  assert.equal(cross.status, 409); assert.match(cross.body.message, /different event/);
  assert.equal((await WorkspaceInvitation.findById(partyGuest.id)).checkedIn, false);
  // Two of the organizer's devices scan the same pass at once: one entry, recorded as the organizer.
  const scans = await Promise.all([1, 2].map(() => as(request(server).post(`/public-events/check-in/${passA}`), token).send({ event: String(conference._id) })));
  assert.equal(scans.filter((scan) => scan.status === 200 && !scan.body.duplicate).length, 1);
  assert.equal(scans.filter((scan) => scan.body.duplicate).length, 1);
  assert.equal(scans[0].body.guest.checkedInVia, "owner");
  // An usher with the PIN checks in the other guest.
  await as(request(server).put(`/events/${conference._id}/check-in/pin`), token).send({ pin: "246810" });
  const access = await request(server).post(`/public-events/check-in/${passB}/access`).send({ pin: "246810" });
  assert.equal((await request(server).post(`/public-events/check-in/${passB}`).send({ accessToken: access.body.accessToken })).body.guest.checkedInVia, "pin");
  // Check-in mode totals and plan: Pro has search; the Plus event scans only.
  const summary = (await as(request(server).get(`/events/${conference._id}/check-in`), token)).body;
  assert.equal(summary.staffMode, true); assert.equal(summary.event.title, "Synthetic conference");
  assert.deepEqual({ ...summary.totals }, { eligible: 2, checkedIn: 2, expectedPeople: 4, arrivedPeople: 4, byOwner: 1, byUsher: 1 });
  assert.equal((await as(request(server).get(`/events/${party._id}/check-in`), token)).body.staffMode, false);
  // The usher's PIN token belongs to the conference only.
  assert.equal((await request(server).post(`/public-events/check-in/${partyPass}`).send({ accessToken: access.body.accessToken })).status, 403);
  // Invalid pass formats are refused without a lookup.
  assert.equal((await as(request(server).post("/public-events/check-in/not-a-pass"), token).send({})).status, 404);
});

test("seating is gated, event-scoped, capacity-checked under concurrency and shown at check-in", async () => {
  const { user, token } = await owner("seating-owner@example.test");
  const other = await owner("seating-other@example.test");
  const event = await readyEvent(user, "birthday"), sibling = await readyEvent(user, "wedding");
  // Seating is Pro-only: Plus events are refused.
  const plus = await readyEvent(user, "wedding", "Plus wedding", "plus");
  assert.equal((await as(request(server).get(`/events/${plus._id}/seating`), token)).status, 403);
  {
    const big = await addGuest(user, event, "Big family", 4), couple = await addGuest(user, event, "Couple", 2), declined = await addGuest(user, event, "Declined");
    const siblingGuest = await addGuest(user, sibling, "Sibling guest");
    await rsvp(big, "Yes", 3); await rsvp(declined, "No", 0);
    for (const body of [{ name: "", shape: "circle", capacity: 8 }, { name: "T", shape: "oval", capacity: 8 }, { name: "T", shape: "circle", capacity: 21 }, { name: "T", shape: "circle", capacity: 8, userId: "x" }]) {
      assert.equal((await as(request(server).post(`/events/${event._id}/seating/tables`), token).send(body)).status, 400);
    }
    let seating = (await as(request(server).post(`/events/${event._id}/seating/tables`), token).send({ name: "Table 1", shape: "circle", capacity: 4 })).body;
    const table = seating.tables[0];
    assert.equal((await as(request(server).get(`/events/${event._id}/seating`), other.token)).status, 404);
    // Big family needs 3 confirmed seats, the couple 2 (awaiting): both cannot fit in 4.
    const results = await Promise.all([big, couple].map((guest) => as(request(server).put(`/events/${event._id}/seating/guests/${guest.id}`), token).send({ tableId: table.id })));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409], JSON.stringify(results.map((r) => r.body)));
    seating = (await as(request(server).get(`/events/${event._id}/seating`), token)).body;
    assert.ok(seating.tables[0].seatsUsed <= 4);
    assert.equal((await as(request(server).put(`/events/${event._id}/seating/guests/${declined.id}`), token).send({ tableId: table.id })).status, 409);
    assert.equal((await as(request(server).put(`/events/${event._id}/seating/guests/${siblingGuest.id}`), token).send({ tableId: table.id })).status, 404, "sibling event guest");
    // One table per invitation; unassign; shrinking below current use is refused.
    const second = (await as(request(server).post(`/events/${event._id}/seating/tables`), token).send({ name: "Table 2", shape: "rectangle", capacity: 10 })).body.tables[1];
    await as(request(server).put(`/events/${event._id}/seating/guests/${big.id}`), token).send({ tableId: second.id });
    await as(request(server).put(`/events/${event._id}/seating/guests/${couple.id}`), token).send({ tableId: second.id });
    seating = (await as(request(server).get(`/events/${event._id}/seating`), token)).body;
    assert.equal(seating.tables[0].guests.length, 0); assert.equal(seating.tables[1].seatsUsed, 5);
    assert.equal((await as(request(server).put(`/events/${event._id}/seating/tables/${second.id}`), token).send({ name: "Table 2", shape: "rectangle", capacity: 4, revision: seating.tables[1].revision })).status, 409);
    assert.equal((await as(request(server).put(`/events/${event._id}/seating/tables/${second.id}`), token).send({ name: "Table 2", shape: "rectangle", capacity: 12, revision: 0 })).status, 409, "stale revision");
    // The table name reaches the usher view.
    await as(request(server).put(`/events/${event._id}/check-in/pin`), token).send({ pin: "135790" });
    const entry = (await request(server).get(`/public-events/invitations/${big.token}`)).body.entry;
    assert.equal((await request(server).get(`/public-events/check-in/${entry.token}`)).body.guest.tableName, "Table 2");
    assert.equal((await as(request(server).put(`/events/${event._id}/seating/guests/${couple.id}`), token).send({ tableId: null })).status, 200);
    seating = (await as(request(server).get(`/events/${event._id}/seating`), token)).body;
    assert.ok(seating.unassigned.some((guest) => guest.guestName === "Couple"));
    assert.equal((await as(request(server).delete(`/events/${event._id}/seating/tables/${second.id}`), other.token)).status, 404);
    assert.equal((await as(request(server).delete(`/events/${event._id}/seating/tables/${second.id}`), token)).status, 200);
  }
});

test("manual WhatsApp sharing records shares, enforces reminder eligibility and cooldown, and keeps phones private", async () => {
  const { user, token } = await owner("whatsapp-owner@example.test");
  const other = await owner("whatsapp-other@example.test");
  const event = await readyEvent(user, "wedding");
  let response = await as(request(server).post(`/events/${event._id}/guests`), token).set("Idempotency-Key", crypto.randomUUID()).send({ guestName: "Phone guest", allowedGuests: 2, category: "Family", phoneNumber: "0803 123 4567" });
  assert.equal(response.status, 201); assert.equal(response.body.guest.phoneNumber, "2348031234567");
  assert.equal((await as(request(server).post(`/events/${event._id}/guests`), token).set("Idempotency-Key", crypto.randomUUID()).send({ guestName: "Bad", allowedGuests: 1, category: "Guest", phoneNumber: "call me" })).status, 400);
  const guest = response.body.guest;
  const share = (kind, auth = token) => as(request(server).post(`/events/${event._id}/guests/${guest.id}/whatsapp-share`), auth).send({ kind });
  response = await share("invitation");
  assert.equal(response.status, 200); assert.equal(response.body.phoneNumber, "2348031234567");
  assert.equal((await share("invitation")).status, 409, "double-click guard");
  assert.equal((await share("invitation", other.token)).status, 404);
  assert.equal((await share("broadcast")).status, 400);
  const reminders = await Promise.all([share("reminder"), share("reminder"), share("reminder")]);
  assert.deepEqual(reminders.map((r) => r.status).sort(), [200, 409, 409]);
  const stored = await WorkspaceInvitation.findById(guest.id);
  assert.equal(stored.whatsappShares.reminderCount, 1); assert.equal(stored.whatsappShares.invitationCount, 1);
  // Responded guests cannot be reminded; phone numbers never reach the guest page.
  await WorkspaceInvitation.updateOne({ _id: guest.id }, { $set: { "whatsappShares.reminderAt": new Date(Date.now() - 25 * 60 * 60 * 1000) } });
  await rsvp(guest, "Yes", 1);
  assert.equal((await share("reminder")).status, 409);
  const publicView = await request(server).get(`/public-events/invitations/${guest.token}`);
  assert.ok(!JSON.stringify(publicView.body).includes("2348031234567"));
  // Unpublished events cannot share links.
  await Workspace.updateOne({ _id: event._id }, { $set: { "invitationSettings.published": false } });
  await WorkspaceInvitation.updateOne({ _id: guest.id }, { $unset: { "whatsappShares.invitationAt": 1 } });
  assert.equal((await share("invitation")).status, 409);
});

test("gift details are display-only, validated, owner-scoped and omitted publicly unless enabled", async () => {
  const { user, token } = await owner("gifts-owner@example.test");
  const event = await readyEvent(user, "birthday");
  const guest = await addGuest(user, event);
  const save = async (body) => as(request(server).put(`/events/${event._id}/gifts`), token).send({ revision: await revisionOf(event), ...body });
  for (const body of [{ enabled: true }, { enabled: false, bankName: "Bank" }, { enabled: true, note: "x", bankName: "B", accountName: "A", accountNumber: "12ab" }, { enabled: true, note: "x", amount: 5000 }]) {
    assert.equal((await save(body)).status, 400, JSON.stringify(body));
  }
  const details = { note: "Your presence is enough.", bankName: "Synthetic Bank", accountName: "Pat Organizer", accountNumber: "0123456789" };
  assert.equal((await save({ enabled: false, ...details })).status, 200);
  assert.equal((await request(server).get(`/public-events/invitations/${guest.token}`)).body.content.gifts, null);
  assert.equal((await save({ enabled: true, ...details })).status, 200);
  assert.deepEqual((await request(server).get(`/public-events/invitations/${guest.token}`)).body.content.gifts, details);
  const features = (await as(request(server).get(`/events/${event._id}/content`), token)).body.content.features;
  assert.equal(features.giftPayments.available, false); assert.equal(features.whatsappCloud.available, true); // Pro event: One-Send with purchased credits
});

test("Made with VowLink footer: shown on new invitations, kept off published ones, hidden only with a plan", async () => {
  const { user } = await owner("footer-owner@example.test");
  const base = { template: "minimalist", accent: "#96702e", message: "Celebrate with us.", rsvpDeadline: null };
  // Published before the footer existed: guests keep the page without it.
  const published = await readyEvent(user, "birthday", "Published party", "plus");
  assert.equal(invitations.settings(published).footer, "hidden");
  const guest = await addGuest(user, published);
  assert.equal((await request(server).get(`/public-events/invitations/${guest.token}`)).body.settings.footer, "hidden");
  // A new draft without a plan shows the footer and cannot hide it.
  const draft = await Workspace.create({ ownerUserId: user._id, type: "wedding", setupState: "ready", wedding: { partner1Name: "Ada", partner2Name: "Tobi" }, shared: { title: "Draft wedding", eventDate: "2031-07-02", timezone: "Africa/Lagos", locationState: "to_be_announced" } });
  assert.equal(invitations.settings(draft).footer, "shown");
  await assert.rejects(invitations.saveSettings(String(user._id), String(draft._id), { ...base, published: false, footer: "hidden", revision: await revisionOf(draft) }), { status: 402 });
  // With any paid plan, it can be hidden and shown again.
  await grant(draft, "free");
  const hidden = await invitations.saveSettings(String(user._id), String(draft._id), { ...base, published: false, footer: "hidden", revision: await revisionOf(draft) });
  assert.equal(hidden.settings.footer, "hidden");
  const shown = await invitations.saveSettings(String(user._id), String(draft._id), { ...base, published: false, footer: "shown", revision: await revisionOf(draft) });
  assert.equal(shown.settings.footer, "shown");
  await assert.rejects(invitations.saveSettings(String(user._id), String(draft._id), { ...base, published: false, footer: "maybe", revision: await revisionOf(draft) }), { status: 400 });
});

test("Plus ushers: the PIN opens the usher page and scans passes; guest search on it is Pro", async () => {
  const { user, token } = await owner("plus-usher@example.test");
  const event = await readyEvent(user, "birthday", "Plus party", "plus");
  const guest = await addGuest(user, event, "Plus Guest", 2); await rsvp(guest, "Yes", 2);
  assert.equal((await as(request(server).put(`/events/${event._id}/check-in/pin`), token).send({ pin: "246810" })).status, 200);
  const access = await request(server).post("/public-events/check-in-staff/access").send({ event: String(event._id), pin: "246810" });
  assert.equal(access.status, 200); assert.equal(access.body.search, false);
  const search = await request(server).post("/public-events/check-in-staff/search").send({ accessToken: access.body.accessToken });
  assert.equal(search.status, 403); assert.equal(search.body.code, "USHER_SEARCH_PRO");
  const entry = (await request(server).get(`/public-events/invitations/${guest.token}`)).body.entry;
  const scan = await request(server).post(`/public-events/check-in/${entry.token}`).send({ accessToken: access.body.accessToken, event: String(event._id) });
  assert.equal(scan.status, 200); assert.equal(scan.body.guest.checkedIn, true);
  // Pro keeps usher search; Classic has no usher access at all.
  const pro = await readyEvent(user, "birthday", "Pro party", "pro");
  await as(request(server).put(`/events/${pro._id}/check-in/pin`), token).send({ pin: "135790" });
  const proAccess = await request(server).post("/public-events/check-in-staff/access").send({ event: String(pro._id), pin: "135790" });
  assert.equal(proAccess.body.search, true);
  assert.equal((await request(server).post("/public-events/check-in-staff/search").send({ accessToken: proAccess.body.accessToken })).status, 200);
  const classic = await readyEvent(user, "birthday", "Classic party", "free");
  assert.equal((await request(server).post("/public-events/check-in-staff/access").send({ event: String(classic._id), pin: "246810" })).status, 403);
});

test("guests' starting theme: optional, validated, kept on design saves and shown to guests", async () => {
  const { user } = await owner("theme-owner@example.test");
  const base = { template: "minimalist", accent: "#96702e", message: "Celebrate with us.", rsvpDeadline: null, published: true };
  const event = await readyEvent(user, "birthday", "Theme party", "plus");
  const guest = await addGuest(user, event);
  // Nothing chosen: guests keep their own theme, as before.
  assert.equal(invitations.settings(event).guestTheme, null);
  assert.equal((await request(server).get(`/public-events/invitations/${guest.token}`)).body.settings.guestTheme, null);
  const light = await invitations.saveSettings(String(user._id), String(event._id), { ...base, guestTheme: "light", revision: await revisionOf(event) });
  assert.equal(light.settings.guestTheme, "light");
  // A save that leaves it out keeps it.
  assert.equal((await invitations.saveSettings(String(user._id), String(event._id), { ...base, revision: await revisionOf(event) })).settings.guestTheme, "light");
  assert.equal((await request(server).get(`/public-events/invitations/${guest.token}`)).body.settings.guestTheme, "light");
  await assert.rejects(invitations.saveSettings(String(user._id), String(event._id), { ...base, guestTheme: "neon", revision: await revisionOf(event) }), { status: 400 });
  assert.equal((await invitations.saveSettings(String(user._id), String(event._id), { ...base, guestTheme: null, revision: await revisionOf(event) })).settings.guestTheme, null);
});

test("event background music: Plus and Pro, real audio or a listed soundtrack, guest-started, replaced cleanly", async () => {
  const { user, token } = await owner("music-owner@example.test");
  const { token: stranger } = await owner("music-stranger@example.test");
  const event = await readyEvent(user, "conference", "Music conference", "plus");
  const classic = await readyEvent(user, "birthday", "Classic party", "free");
  const guest = await addGuest(user, event);
  const put = (id, body, who = token) => as(request(server).put(`/events/${id}/invitation/music`), who).send(body);
  const mp3 = `data:audio/mpeg;base64,${Buffer.concat([Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00", "latin1"), Buffer.alloc(4096, 0x22)]).toString("base64")}`;
  const SOUNDTRACK = require("../utils/mediaPolicy").CURATED_SOUNDTRACKS[0];
  // Plans and ownership.
  assert.equal((await put(classic._id, { soundtrack: SOUNDTRACK })).status, 403);
  assert.equal((await put(event._id, { soundtrack: SOUNDTRACK }, stranger)).status, 404);
  // Only real audio and listed soundtracks; never a web address to fetch.
  for (const bad of [{ soundtrack: "https://evil.example/song.mp3" }, { file: "https://evil.example/song.mp3" }, { file: `data:audio/mpeg;base64,${Buffer.from("<html>").toString("base64")}` },
    { file: mp3, soundtrack: SOUNDTRACK }, { soundtrack: SOUNDTRACK, storageId: "x" }, { soundtrack: SOUNDTRACK, loop: "yes" }, { soundtrack: SOUNDTRACK, title: "x".repeat(81) }])
    assert.equal((await put(event._id, bad)).status, 400, JSON.stringify(bad).slice(0, 60));
  // A listed soundtrack, then the organizer's own file with a title and no loop.
  let response = await put(event._id, { soundtrack: SOUNDTRACK });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.deepEqual(response.body.settings.music, { source: "soundtrack", url: SOUNDTRACK, title: "", loop: true });
  response = await put(event._id, { file: mp3, title: "Our song", loop: false });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const uploaded = response.body.settings.music.url;
  assert.match(uploaded, /\/music\//); assert.equal(response.body.settings.music.loop, false);
  assert.doesNotMatch(JSON.stringify(response.body), /storageId/);
  // A design save keeps the music; guests see it (no storage key).
  await invitations.saveSettings(String(user._id), String(event._id), { template: "minimalist", accent: "#96702e", message: "Hello.", published: true, rsvpDeadline: null, revision: await revisionOf(event) });
  let page = await request(server).get(`/public-events/invitations/${guest.token}`);
  assert.deepEqual(page.body.settings.music, { source: "upload", url: uploaded, title: "Our song", loop: false });
  assert.doesNotMatch(JSON.stringify(page.body), /storageId/);
  // Changing only the loop keeps the file; replacing it deletes the old upload.
  response = await put(event._id, { loop: true });
  assert.equal(response.body.settings.music.url, uploaded); assert.equal(response.body.settings.music.title, "Our song");
  const before = destroyed.length;
  response = await put(event._id, { soundtrack: SOUNDTRACK });
  assert.equal(destroyed.length, before + 1); assert.ok(uploaded.endsWith(destroyed.at(-1)));
  // Removing is always possible; guests then have no music at all.
  assert.equal((await as(request(server).delete(`/events/${event._id}/invitation/music`), token).send()).status, 200);
  assert.equal((await as(request(server).delete(`/events/${event._id}/invitation/music`), token).send()).status, 404);
  page = await request(server).get(`/public-events/invitations/${guest.token}`);
  assert.equal(page.body.settings.music, null);
  // Music saved on a plan that no longer includes it is not shown to guests.
  await Workspace.updateOne({ _id: classic._id }, { $set: { "invitationSettings.music": { source: "soundtrack", url: SOUNDTRACK, loop: true, updatedAt: new Date() } } });
  const classicGuest = await addGuest(user, classic);
  assert.equal((await request(server).get(`/public-events/invitations/${classicGuest.token}`)).body.settings.music, null);
});
