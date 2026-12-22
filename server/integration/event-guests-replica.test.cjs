// Opt-in real MongoDB integration tests for Milestone 2 guests, CSV and registration.
// Run from server/: node --test integration/event-guests-replica.test.cjs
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
// A real image: uploads are decoded and optimized (imageOptimizer.js). Built in before().
let PNG = "";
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
    ...(type === "wedding" ? { wedding: { partner1Name: "Ada", partner2Name: "Tobi" } } : type === "birthday" ? { birthday: { honoreeName: "Robin", organizerName: "Pat" } } : { host: { hostName: "Pat Events" } }),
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
  PNG = `data:image/png;base64,${(await require("sharp")({ create: { width: 480, height: 360, channels: 3, background: { r: 150, g: 110, b: 70 } } }).png().toBuffer()).toString("base64")}`;
  replica = await startLocalReplica({ database: "vowlink_event_guests_integration" });
  await mongoose.connect(replica.uri, { serverSelectionTimeoutMS: 10000 });
  User = require("../models/User"); Workspace = require("../models/EventWorkspace"); WorkspaceInvitation = require("../models/WorkspaceInvitation");
  Invitation = require("../models/Invitation"); RSVP = require("../models/RSVP"); invitations = require("../services/workspaceInvitations");
  await Promise.all([User.init(), Workspace.init(), WorkspaceInvitation.init(), Invitation.init(), RSVP.init()]);
  require("../services/mediaStorage").setMediaStorage({
    async upload(dataUri, { folder }) { const id = `${folder}/${crypto.randomUUID()}`; stored.push(id); return { url: `https://res.cloudinary.com/synthetic/image/upload/${id}.png`, storageId: id }; },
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

const guestFiles = () => require("../services/workspaceGuestImport");
const importCsv = (token, event, csv, extra = {}) => as(request(server).post(`/events/${event._id}/guests/import`), token).send({ csv, ...extra });

test("invitation design choices validate, persist and reach the guest view without registration details", async () => {
  const { user, token } = await owner("design@example.test");
  const event = await readyEvent(user, "conference", "Design summit");
  const base = { template: "summit", accent: "#1f7a72", message: "Join us.", published: true, rsvpDeadline: null };
  let response = await as(request(server).put(`/events/${event._id}/invitation`), token).send({ ...base, revision: await revisionOf(event), font: "comic" });
  assert.equal(response.status, 400);
  response = await as(request(server).put(`/events/${event._id}/invitation`), token).send({ ...base, revision: await revisionOf(event), font: "modern", layout: "split", imagery: "geometric", tone: "dark", showDescription: false,
    registration: { enabled: true, maxPeople: 3, partyMax: 2 } });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.settings.layout, "split");
  assert.match(response.body.settings.registration.slug, /^[a-f0-9]{24}$/);
  const slug = response.body.settings.registration.slug;
  // An older client that omits design fields keeps them, and the link slug is stable.
  response = await as(request(server).put(`/events/${event._id}/invitation`), token).send({ ...base, revision: await revisionOf(event), registration: { enabled: false, maxPeople: null, partyMax: 1 } });
  assert.equal(response.body.settings.tone, "dark");
  assert.equal(response.body.settings.registration.slug, slug);
  // Legacy templates remain valid.
  response = await as(request(server).put(`/events/${event._id}/invitation`), token).send({ ...base, template: "floral", revision: await revisionOf(event) });
  assert.equal(response.status, 200);
  const guest = await invitations.createGuest(String(user._id), String(event._id), crypto.randomUUID(), { guestName: "Ngozi", allowedGuests: 1, category: "VIP", greeting: "Dear Dr. Ngozi,", customMessage: "Thank you for chairing the panel.", email: "ngozi@example.test", group: "Speakers" });
  assert.equal(guest.greeting, "Dear Dr. Ngozi,");
  const view = await request(server).get(`/public-events/invitations/${guest.token}`);
  assert.equal(view.status, 200);
  assert.equal(view.body.guest.greeting, "Dear Dr. Ngozi,");
  assert.equal(view.body.guest.customMessage, "Thank you for chairing the panel.");
  assert.equal(view.body.settings.registration, undefined);
  assert.doesNotMatch(JSON.stringify(view.body), /ngozi@example|Speakers/);
  // Unpersonalized guests show no placeholder note.
  const plain = await addGuest(user, event, "Plain guest", 1);
  assert.equal(plain.greeting, ""); assert.equal(plain.customMessage, "");
});

test("CSV import previews, flags problems, enforces capacity on the server and never imports twice", async () => {
  const { user, token } = await owner("import@example.test");
  const other = await owner("import-other@example.test");
  const event = await readyEvent(user, "conference", "Import forum", "free");
  await addGuest(user, event, "Existing Person", 2);
  const csv = "Name,Phone,Email,Category,Group,Party size,Greeting,Message\r\nAmaka Eze,08012345678,amaka@example.test,vip,Speakers,1,\"Dear {name},\",\"Thanks, see you\"\r\nExisting Person,,,,,1,,\r\n,08000000000,,,,1,,\r\nBola,,bad-email,,,1,,\r\nAmaka Eze,08012345678,,,,1,,\r\nChi,,,Friend,,12,,\r\n";
  let response = await importCsv(token, event, csv);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.deepEqual(response.body.rows.map(row => row.status), ["ready", "duplicate", "invalid", "invalid", "duplicate", "invalid"]);
  assert.equal(response.body.rows[0].greeting, "Dear Amaka Eze,");
  assert.equal(response.body.summary.remaining, 18);
  assert.equal(await WorkspaceInvitation.countDocuments({ workspaceId: event._id }), 1, "A preview writes nothing.");
  // Another owner can neither preview nor import into this event.
  assert.equal((await importCsv(other.token, event, csv)).status, 404);
  assert.equal((await as(request(server).get(`/events/${event._id}/guests/export`), other.token)).status, 404);
  // A missing Name column is a file-level error.
  assert.equal((await importCsv(token, event, "Phone,Email\r\n080,a@b.co\r\n")).body.code, "MISSING_NAME_COLUMN");
  const importKey = crypto.randomUUID();
  response = await importCsv(token, event, csv, { dryRun: false, importKey });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.imported, 1);
  assert.equal(response.body.rejected.length, 5);
  // Retrying the same import is a replay; re-uploading the file finds only duplicates.
  response = await importCsv(token, event, csv, { dryRun: false, importKey });
  assert.equal(response.body.replayed, true);
  response = await importCsv(token, event, csv, { dryRun: false, importKey: crypto.randomUUID() });
  assert.equal(response.body.code, "NOTHING_TO_IMPORT");
  assert.equal(await WorkspaceInvitation.countDocuments({ workspaceId: event._id, revokedAt: null }), 2);
  // Classic allows 20 people: 3 used, so 18 more is refused as a whole, even when the UI is bypassed.
  const big = `Name,Party size\r\n${Array.from({ length: 2 }, (_, index) => `Big party ${index},9`).join("\r\n")}\r\n`;
  response = await importCsv(token, event, big, { dryRun: false, importKey: crypto.randomUUID() });
  assert.equal(response.status, 409);
  assert.equal(response.body.code, "GUEST_LIMIT_REACHED");
  assert.equal(await WorkspaceInvitation.countDocuments({ workspaceId: event._id, revokedAt: null }), 2);
  // Concurrent imports of different files cannot overrun the plan together.
  const half = name => `Name,Party size\r\n${name} A,8\r\n`;
  const results = await Promise.all([importCsv(token, event, half("First"), { dryRun: false, importKey: crypto.randomUUID() }), importCsv(token, event, half("Second"), { dryRun: false, importKey: crypto.randomUUID() }), importCsv(token, event, half("Third"), { dryRun: false, importKey: crypto.randomUUID() })]);
  assert.ok(results.some(item => item.status === 409));
  assert.ok(await invitations.admittedPeople(event._id) <= 20);
  // The export carries guest and RSVP details, neutralises formulas and re-imports as duplicates.
  const amaka = await WorkspaceInvitation.findOne({ workspaceId: event._id, guestName: "Amaka Eze" });
  await rsvp({ token: amaka.slug }, "Yes", 1, "=HYPERLINK(\"x\")");
  const exported = await as(request(server).get(`/events/${event._id}/guests/export`).set("Origin", "http://localhost:5300"), token);
  assert.equal(exported.status, 200);
  assert.match(exported.headers["content-type"], /text\/csv/);
  assert.match(exported.headers["cache-control"], /no-store/);
  assert.match(exported.text, /Amaka Eze,2348012345678,amaka@example\.test,VIP,Speakers,1,"Dear Amaka Eze,","Thanks, see you",import,http:\/\/localhost:5300\/event-invite\/[a-f0-9]{48},Attending,1/);
  assert.match(exported.text, /"'=HYPERLINK\(""x""\)"/);
  response = await importCsv(token, event, exported.text);
  assert.equal(response.body.summary.ready, 0);
  const template = await as(request(server).get(`/events/${event._id}/guests/template`), token);
  assert.match(template.text, /^﻿Name,Phone,Email,Category,Group,Party size,Greeting,Message/);
  assert.match(template.text, /Speakers/);
});

test("the original wedding CSV format imports into a wedding event with its sender groups", async () => {
  const { user, token } = await owner("wedding-csv@example.test");
  const event = await readyEvent(user, "wedding", "Ada and Tobi", "plus");
  const legacy = "﻿Guest Name,Category,Allowed Guests,Personalized Greeting,Personalized Custom Message,Phone Number,Sender Group\n\"Chidera Okonkwo\",Friend,2,\"Dear Chidera,\",\"Can't wait to dance on our wedding night!\",09012345678,general\n\"Engr. Tunde & Family\",Family,5,\"Dear Uncle Tunde & Family,\",\"We hope to see the whole family there!\",2348022222222,bride\n\"Senator Marcus\",VIP,1,\"Dear Senator Marcus,\",\"We would be highly honored by your presence.\",,groom\n";
  let response = await importCsv(token, event, legacy);
  assert.equal(response.body.format, "wedding");
  assert.equal(response.body.summary.ready, 3);
  response = await importCsv(token, event, legacy, { dryRun: false, importKey: crypto.randomUUID() });
  assert.equal(response.body.imported, 3);
  const list = (await as(request(server).get(`/events/${event._id}/guests`), token)).body.guests;
  const tunde = list.find(guest => guest.guestName === "Engr. Tunde & Family");
  assert.equal(tunde.group, "Bride's side"); assert.equal(tunde.allowedGuests, 5); assert.equal(tunde.phoneNumber, "2348022222222");
  assert.equal(list.find(guest => guest.guestName === "Chidera Okonkwo").phoneNumber, "2349012345678");
  // Headerless legacy rows still work, and imported guests can RSVP as before.
  response = await importCsv(token, event, "\"Kemi Nelson\",Friend,2,\"Dear Kemi,\",\"Join us!\",+2349033333333,both\n", { dryRun: false, importKey: crypto.randomUUID() });
  assert.equal(response.body.imported, 1);
  const kemi = await WorkspaceInvitation.findOne({ workspaceId: event._id, guestName: "Kemi Nelson" });
  assert.equal(kemi.group, "Both sides");
  assert.deepEqual(await rsvp({ token: kemi.slug }, "Yes", 2), { attending: "Yes", numberOfGuests: 2 });
  await assert.rejects(rsvp({ token: kemi.slug }, "Yes", 3), /allowance/);
  // Legacy wedding invitations are untouched by workspace imports.
  assert.equal(await Invitation.countDocuments({}), 0);
});

test("public registration enforces publishing, capacity, party size and duplicates while protecting guest data", async () => {
  const { user, token } = await owner("register@example.test");
  const event = await readyEvent(user, "conference", "Open day", "free");
  const save = async (registration, published = true) => as(request(server).put(`/events/${event._id}/invitation`), token)
    .send({ template: "summit", accent: "#1f7a72", message: "Register.", published, rsvpDeadline: null, revision: await revisionOf(event), registration });
  let response = await save({ enabled: true, maxPeople: 4, partyMax: 2 });
  const slug = response.body.settings.registration.slug;
  const register = (body) => request(server).post(`/public-events/register/${slug}`).send({ guestName: "Visitor", email: "visitor@example.test", phone: "08011111111", partySize: 1, ...body });
  response = await request(server).get(`/public-events/register/${slug}`);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.registration, { open: true, closed: false, full: false, partyMax: 2 });
  assert.doesNotMatch(JSON.stringify(response.body), /ownerUserId|maxPeople|slug|register@example/);
  assert.equal((await register({ partySize: 3 })).status, 400);
  response = await register({ partySize: 2 });
  assert.equal(response.status, 201);
  assert.match(response.body.token, /^[a-f0-9]{48}$/);
  const view = await request(server).get(`/public-events/invitations/${response.body.token}`);
  assert.deepEqual(view.body.response, { attending: "Yes", numberOfGuests: 2 });
  // Same email (any case) or phone cannot register twice, and gets no link back.
  response = await register({ email: "VISITOR@example.test", phone: "08022222222" });
  assert.equal(response.status, 409); assert.equal(response.body.token, undefined);
  assert.equal((await register({ email: "new@example.test", phone: "+2348011111111" })).status, 409);
  // Concurrent registrations cannot exceed the organizer's cap of 4 people.
  const burst = await Promise.all(["a", "b", "c"].map((name, index) => register({ guestName: name, email: `${name}@example.test`, phone: `0803000000${index}`, partySize: 1 })));
  assert.equal(burst.filter(item => item.status === 201).length, 2);
  assert.ok(burst.some(item => item.status === 409));
  response = await request(server).get(`/public-events/register/${slug}`);
  assert.equal(response.body.registration.full, true);
  // Owner sees registrants as ordinary guests.
  const list = (await as(request(server).get(`/events/${event._id}/guests`), token)).body.guests;
  assert.equal(list.filter(guest => guest.source === "registration").length, 3);
  // Disabled, unpublished or unpaid events are not reachable.
  await save({ enabled: false, maxPeople: 4, partyMax: 2 });
  assert.equal((await request(server).get(`/public-events/register/${slug}`)).status, 404);
  const unpaid = await readyEvent(user, "conference", "Unpaid", null);
  const unpaidSave = await as(request(server).put(`/events/${unpaid._id}/invitation`), token).send({ template: "summit", accent: "#1f7a72", message: "x", published: false, rsvpDeadline: null, revision: await revisionOf(unpaid), registration: { enabled: true, maxPeople: null, partyMax: 1 } });
  assert.equal((await request(server).get(`/public-events/register/${unpaidSave.body.settings.registration.slug}`)).status, 404);
  assert.equal((await request(server).get("/public-events/register/not-a-slug")).status, 404);
});

test("invitation photo upload is owner-only, survives design saves, replaces cleanly and never exposes its storage key", async () => {
  const { user, token } = await owner("photo@example.test");
  const { token: stranger } = await owner("photo-stranger@example.test");
  const event = await readyEvent(user, "graduation", "Photo graduation", null);
  const put = (image, who = token) => as(request(server).put(`/events/${event._id}/invitation/photo`), who).send({ image });
  // Type, size and byte checks reuse the gallery rules.
  assert.equal((await put("data:image/gif;base64,R0lGODlhAQABAAAAACw=")).status, 400);
  assert.equal((await put(`data:image/png;base64,${Buffer.from("not really a png").toString("base64")}`)).status, 400);
  assert.equal((await put(`data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(5 * 1024 * 1024)]).toString("base64")}`)).status, 400);
  assert.equal((await put(PNG, stranger)).status, 404);
  assert.equal((await as(request(server).put(`/events/${event._id}/invitation/photo`), token).send({ image: PNG, storageId: "x" })).status, 400);
  // Works on an unpaid event so the design can be finished before paying.
  let response = await put(PNG);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const first = response.body.settings.photo.url;
  assert.match(first, /\/invitation\//);
  assert.doesNotMatch(JSON.stringify(response.body), /storageId/);
  // An ordinary design save (with a placement) keeps the photo.
  response = await as(request(server).put(`/events/${event._id}/invitation`), token).send({ template: "laurel", accent: "#1f7a72", message: "Celebrate.", published: false, rsvpDeadline: null, revision: response.body.event.revision, photoPlacement: "portrait" });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.settings.photo.url, first);
  assert.equal(response.body.settings.photoPlacement, "portrait");
  assert.equal((await as(request(server).put(`/events/${event._id}/invitation`), token).send({ template: "laurel", accent: "#1f7a72", message: "x", published: false, rsvpDeadline: null, revision: response.body.event.revision, photoPlacement: "background" })).status, 400);
  // The photo can also sit behind the whole page, as on the original VowLink; it is a choice, never required.
  response = await as(request(server).put(`/events/${event._id}/invitation`), token).send({ template: "laurel", accent: "#1f7a72", message: "Celebrate.", published: false, rsvpDeadline: null, revision: response.body.event.revision, photoPlacement: "backdrop" });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.settings.photoPlacement, "backdrop");
  // Openings: an unchosen one is only suggested on a draft, a saved choice sticks, unknown ones are refused.
  const design = (extra, revision) => as(request(server).put(`/events/${event._id}/invitation`), token).send({ template: "laurel", accent: "#1f7a72", message: "Celebrate.", published: false, rsvpDeadline: null, photoPlacement: "portrait", revision, ...extra });
  assert.equal((await design({ opening: "fireworks" }, response.body.event.revision)).status, 400);
  response = await design({ opening: "digital" }, response.body.event.revision);
  assert.equal(response.body.settings.opening, "digital");
  response = await design({}, response.body.event.revision);
  assert.equal(response.body.settings.opening, "digital");
  // The design library: new designs save with their own lettering and an optional mood, and the photo stays.
  assert.equal((await design({ template: "vaporwave" }, response.body.event.revision)).status, 400);
  assert.equal((await design({ mood: "gloomy" }, response.body.event.revision)).status, 400);
  response = await design({ template: "neon-grid", font: "signature", tone: "dark", mood: "professional" }, response.body.event.revision);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.deepEqual([response.body.settings.template, response.body.settings.font, response.body.settings.mood, response.body.settings.opening, response.body.settings.photo.url], ["neon-grid", "signature", "professional", "digital", first]);
  response = await design({ template: "artwork", mood: null }, response.body.event.revision);
  assert.deepEqual([response.body.settings.template, response.body.settings.mood], ["artwork", null]);
  const { settings: readSettings } = require("../services/workspaceInvitations");
  const designOf = (published) => ({ type: "wedding", invitationSettings: { template: "floral", published, toObject() { return { template: "floral", published }; } } });
  assert.equal(readSettings(designOf(true)).opening, "direct");
  assert.equal(readSettings(designOf(false)).opening, "classic");
  // Artwork compatibility: published before the refresh keeps the classic artwork, a draft gets the refreshed one,
  // an organizer's choice is kept, and an ordinary design save stores the current look so it never shifts later.
  assert.deepEqual([readSettings(designOf(true)).artwork, readSettings(designOf(false)).artwork], ["classic", "refreshed"]);
  assert.equal(readSettings({ ...designOf(false), firstPublishedAt: new Date() }).artwork, "classic");
  const chosen = { type: "wedding", invitationSettings: { toObject: () => ({ template: "floral", published: true, artwork: "refreshed" }) } };
  assert.equal(readSettings(chosen).artwork, "refreshed");
  assert.equal((await design({ artwork: "vintage" }, response.body.event.revision)).status, 400);
  response = await design({ artwork: "refreshed" }, response.body.event.revision);
  assert.equal(response.body.settings.artwork, "refreshed");
  response = await design({ artwork: "classic" }, response.body.event.revision);
  assert.equal(response.body.settings.artwork, "classic");
  response = await design({}, response.body.event.revision);
  assert.equal(response.body.settings.artwork, "classic");
  // Replacing deletes the old file; parallel replacements leave no orphan.
  const before = destroyed.length;
  const burst = await Promise.all([put(PNG), put(PNG), put(PNG)]);
  const won = burst.filter(item => item.status === 200);
  assert.ok(won.length >= 1);
  const saved = await Workspace.findById(event._id);
  const live = saved.invitationSettings.photo.storageId;
  const uploadedHere = stored.filter(id => id.startsWith(`vowlink/events/${event._id}/invitation`));
  assert.deepEqual(uploadedHere.filter(id => id !== live && !destroyed.includes(id)), [], "every replaced or losing upload is cleaned up");
  assert.ok(destroyed.length > before);
  // The guest view shows the photo but not the storage key.
  await grant(event, "free");
  await as(request(server).put(`/events/${event._id}/invitation`), token).send({ template: "laurel", accent: "#1f7a72", message: "Celebrate.", published: true, rsvpDeadline: null, revision: await revisionOf(event) });
  const guest = await addGuest(user, event, "Photo guest", 1);
  const view = await request(server).get(`/public-events/invitations/${guest.token}`);
  assert.equal(view.body.settings.photo.url, saved.invitationSettings.photo.url);
  assert.doesNotMatch(JSON.stringify(view.body), /storageId|vowlink\/events\/[a-f0-9]+\/invitation\/[^.]+"/);
  // Removing is owner-only and deletes the stored file.
  assert.equal((await as(request(server).delete(`/events/${event._id}/invitation/photo`), stranger)).status, 404);
  response = await as(request(server).delete(`/events/${event._id}/invitation/photo`), token);
  assert.equal(response.status, 200);
  assert.equal(response.body.settings.photo, null);
  assert.ok(destroyed.includes(live));
  assert.equal((await as(request(server).delete(`/events/${event._id}/invitation/photo`), token)).status, 404);
});

test("event guest capacity: exact-limit and over-limit imports show the numbers, unpaid drafts prepare, upgrades raise the limit", async () => {
  const { user, token } = await owner("capacity@example.test");
  const event = await readyEvent(user, "birthday", "Capacity party", "free");
  await addGuest(user, event, "Already Here", 4);
  const file = (n, size, prefix = "Row") => `Name,Party size\r\n${Array.from({ length: n }, (_, index) => `${prefix} ${index},${size}`).join("\r\n")}\r\n`;
  // Exactly the 16 places left: shown and allowed.
  let response = await importCsv(token, event, file(8, 2));
  assert.deepEqual({ ...response.body.summary, plan: undefined }, { rows: 8, ready: 8, invalid: 0, duplicate: 0, people: 16, existingPeople: 4, totalPeople: 20, limit: 20, remaining: 16, over: 0, fits: true, plan: undefined });
  assert.equal((await importCsv(token, event, file(8, 2), { dryRun: false, importKey: crypto.randomUUID() })).body.imported, 8);
  assert.equal(await invitations.admittedPeople(event._id), 20);
  // One person over: the preview says by how much, the import is refused whole, nothing is truncated.
  response = await importCsv(token, event, `Name,Party size\r\nOne More,1\r\nRow 0,2\r\n,1\r\n`);
  assert.equal(response.body.summary.fits, false); assert.equal(response.body.summary.over, 1); assert.equal(response.body.summary.duplicate, 1); assert.equal(response.body.summary.invalid, 1);
  response = await importCsv(token, event, `Name,Party size\r\nOne More,1\r\n`, { dryRun: false, importKey: crypto.randomUUID() });
  assert.equal(response.status, 409); assert.equal(response.body.code, "GUEST_LIMIT_REACHED");
  assert.equal(await invitations.admittedPeople(event._id), 20);
  // Raising a party size is refused the same way; lowering is fine.
  const guest = await WorkspaceInvitation.findOne({ workspaceId: event._id, guestName: "Already Here" });
  await assert.rejects(invitations.editGuest(String(user._id), String(event._id), String(guest._id), { guestName: "Already Here", allowedGuests: 5, category: "Friend", revision: guest.__v }), (error) => error.code === "GUEST_LIMIT_REACHED");
  // Upgrading to Plus raises the limit to 100 straight away.
  await require("../models/EventEntitlement").updateOne({ workspaceId: event._id }, { $set: { tier: "plus" } }); // what an upgrade payment records
  assert.equal((await importCsv(token, event, file(40, 2, "Plus"), { dryRun: false, importKey: crypto.randomUUID() })).body.imported, 40);
  assert.equal(await invitations.admittedPeople(event._id), 100);
  assert.equal((await importCsv(token, event, file(1, 1, "Late"))).body.summary.over, 1);
  // Unpaid drafts prepare their list (up to 500) and export it; checkout then needs a plan that covers it.
  const draft = await readyEvent(user, "birthday", "Unpaid draft", null);
  response = await importCsv(token, draft, file(30, 1, "Draft"), { dryRun: false, importKey: crypto.randomUUID() });
  assert.equal(response.body.imported, 30);
  const exported = await as(request(server).get(`/events/${draft._id}/guests/export`), token);
  assert.equal(exported.status, 200); assert.match(exported.text, /Draft 29/);
  await assert.rejects(require("../services/eventPayments").initialize(String(user._id), String(draft._id), { tier: "free" }), (error) => error.code === "PLAN_TOO_SMALL");
});
