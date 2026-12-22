// Real MongoDB (replica set) integration tests for the original wedding dashboard:
// designs open on every plan, the Slideshow of Memories settings, the guest-link edit
// allow-list and gallery photo ownership (19 December 2026).
// Run from server/: node --test integration/original-dashboard-replica.test.cjs
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const net = require("node:net");
const http = require("node:http");

for (const key of Object.keys(process.env)) {
  if (!/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|HOME|NODE_TEST_CONTEXT)$/i.test(key)) delete process.env[key];
}
Object.assign(process.env, { NODE_ENV: "test", JWT_SECRET: crypto.randomBytes(32).toString("hex"), JWT_REFRESH_SECRET: crypto.randomBytes(32).toString("hex"), PUBLIC_SITE_URL: "https://vowlink.example" });
let externalAttempts = 0;
const originalConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof options === "object" ? options.host : args[1];
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) { externalAttempts++; throw new Error("Integration tests block external TCP."); }
  return originalConnect.apply(this, args);
};
const originalFetch = globalThis.fetch;
globalThis.fetch = () => { externalAttempts++; throw new Error("Integration tests block fetch."); };

const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const express = require("express");
const request = require("supertest");
const { startLocalReplica } = require("../scripts/local-replica.cjs");
let replica, server, User, Invitation;
// The photo delete route asks Cloudinary to remove the file; record the calls instead.
const destroyedFiles = [];

const token = (user) => jwt.sign({ id: user._id, email: user.email, role: "user" }, process.env.JWT_SECRET, { expiresIn: "1h" });
const as = (req, user) => req.set("Authorization", `Bearer ${token(user)}`);
const couple = (email, extra = {}) => User.create({ email, password: "synthetic-hash", partner1Name: "Ada", partner2Name: "Tobi", weddingDate: new Date("2031-06-01T00:00:00Z"), ...extra });

before(async () => {
  replica = await startLocalReplica({ database: "vowlink_original_dashboard_integration" });
  await mongoose.connect(replica.uri, { serverSelectionTimeoutMS: 10000 });
  User = require("../models/User"); Invitation = require("../models/Invitation");
  await Promise.all([User.init(), Invitation.init()]);
  const cloudinary = require("cloudinary").v2;
  cloudinary.uploader.destroy = async (publicId) => { destroyedFiles.push(publicId); return { result: "ok" }; };
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use("/auth", require("../routes/authRoutes"));
  app.use("/accounts", require("../routes/accountRoutes"));
  app.use("/invitations", require("../routes/invitationRoutes"));
  // Each synthetic guest replies from its own address, so the per-IP RSVP limit is not hit.
  app.set("trust proxy", true);
  app.use("/rsvps", require("../routes/rsvpRoutes"));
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

test("every design, lettering and text colour is open on every plan, including free preparation", async () => {
  const pro = "/Pro Plans Vowlink/ChatGPT Image Jun 25, 2026, 01_11_17 PM (1).webp";
  for (const tier of ["unpaid", "free", "plus", "pro"]) {
    const user = await couple(`designs-${tier}@example.test`, { tier });
    for (const body of [{ cardTheme: "stardust" }, { cardTheme: "forest" }, { cardTheme: "navy" }, { cardTheme: "custom", customCardBg: pro }]) {
      const response = await as(request(server).put("/auth/me"), user).send({ ...body, customFontFamily: "script", customTextColor: "#a8566a" });
      assert.equal(response.status, 200, `${tier} ${JSON.stringify(body)}: ${JSON.stringify(response.body)}`);
    }
    const saved = await User.findById(user._id).lean();
    assert.equal(saved.cardTheme, "custom"); assert.equal(saved.customCardBg, pro);
    assert.equal(saved.customFontFamily, "script"); assert.equal(saved.customTextColor, "#a8566a");
    assert.equal((await as(request(server).put("/auth/me"), user).send({ cardTheme: "not-a-theme" })).status, 400);
  }
  // Features other than design keep their plans: Classic still cannot add music, and a gallery
  // photo can only come from this couple's own optimized uploads.
  const classic = await couple("designs-classic-features@example.test", { tier: "free" });
  assert.equal((await as(request(server).put("/auth/me"), classic).send({ musicUrl: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" })).status, 403);
  assert.equal((await as(request(server).put("/auth/me"), classic).send({ galleryPhotos: ["https://media.example/a.webp"] })).status, 400);
});

test("Slideshow of Memories: paid plans set heading, layout, visibility and captions; guests receive them; unpaid keeps what it has", async () => {
  const photos = ["https://res.cloudinary.com/demo/image/upload/v1/vowlink/couples/a.webp", "https://res.cloudinary.com/demo/image/upload/v1/vowlink/couples/b.webp"];
  const plus = await couple("memories-plus@example.test", { tier: "plus", galleryPhotos: photos });
  const response = await as(request(server).put("/auth/me"), plus).send({
    galleryPhotos: [photos[1], photos[0]],
    gallerySettings: { visible: true, heading: "Our Memories", subheading: "Ten years together", layout: "grid" },
    galleryCaptions: [{ url: photos[0], caption: "First date" }, { url: "https://elsewhere.example/x.webp", caption: "not ours" }, { url: photos[1], caption: "  " }],
  });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const saved = await User.findById(plus._id).lean();
  assert.deepEqual(saved.galleryPhotos, [photos[1], photos[0]]);
  assert.deepEqual(saved.gallerySettings, { heading: "Our Memories", subheading: "Ten years together", layout: "grid" });
  assert.deepEqual(saved.galleryCaptions, [{ url: photos[0], caption: "First date" }]);
  await Invitation.create({ userId: plus._id, guestName: "Memories guest", slug: "memories-guest", greeting: "Dear", customMessage: "Join us", allowedGuests: 1 });
  const guestView = (await request(server).get("/invitations/slug/memories-guest")).body;
  const host = guestView.data?.userId || guestView.userId || guestView.invitation?.userId;
  assert.ok(host, JSON.stringify(Object.keys(guestView)));
  assert.equal(host.gallerySettings.heading, "Our Memories"); assert.equal(host.galleryCaptions[0].caption, "First date");
  // Hiding keeps the photos.
  assert.equal((await as(request(server).put("/auth/me"), plus).send({ gallerySettings: { visible: false } })).status, 200);
  const hidden = await User.findById(plus._id).lean();
  assert.equal(hidden.gallerySettings.hidden, true); assert.equal(hidden.galleryPhotos.length, 2);
  // Every paid plan, Classic included, can change the gallery (December 2026); unpaid accounts
  // cannot, but saving unchanged settings is fine.
  const classic = await couple("memories-classic@example.test", { tier: "free" });
  assert.equal((await as(request(server).put("/auth/me"), classic).send({ gallerySettings: { heading: "Our Memories", layout: "masonry" } })).status, 200);
  const unpaid = await couple("memories-unpaid@example.test", { tier: "unpaid" });
  assert.equal((await as(request(server).put("/auth/me"), unpaid).send({ gallerySettings: { visible: true, heading: "", layout: "slideshow" } })).status, 200);
  assert.equal((await as(request(server).put("/auth/me"), unpaid).send({ gallerySettings: { heading: "Our Memories" } })).status, 403);
});

test("gallery photos can only be deleted by the couple whose gallery holds them", async () => {
  const photo = "https://res.cloudinary.com/demo/image/upload/v1/vowlink/couples/victim.webp";
  const owner = await couple("photo-owner@example.test", { tier: "pro", galleryPhotos: [photo], galleryCaptions: [{ url: photo, caption: "Ours" }] });
  const intruder = await couple("photo-intruder@example.test", { tier: "pro" });
  const attempt = await as(request(server).delete("/auth/gallery-photo"), intruder).send({ photoUrl: photo });
  assert.equal(attempt.status, 404);
  assert.equal(destroyedFiles.length, 0, "no file was deleted");
  assert.deepEqual((await User.findById(owner._id).lean()).galleryPhotos, [photo]);
  const own = await as(request(server).delete("/auth/gallery-photo"), owner).send({ photoUrl: photo });
  assert.equal(own.status, 200);
  assert.deepEqual(destroyedFiles, ["vowlink/couples/victim"]);
  const after = await User.findById(owner._id).lean();
  assert.deepEqual(after.galleryPhotos, []); assert.deepEqual(after.galleryCaptions, []);
});

test("editing a guest link changes only the allowed fields, and only on the couple's own links", async () => {
  const owner = await couple("links-owner@example.test", { tier: "pro" });
  const other = await couple("links-other@example.test", { tier: "pro" });
  const link = await Invitation.create({ userId: owner._id, guestName: "Original guest", slug: "original-guest-link", greeting: "Dear", customMessage: "Join us", allowedGuests: 2,
    checkInToken: "synthetic-check-in-token", hasRSVPed: false });
  const before = await Invitation.findById(link._id).lean();
  const response = await as(request(server).put(`/invitations/${link._id}`), owner).send({
    guestName: "  Renamed guest ", greeting: "Hello", customMessage: "See you there", allowedGuests: 3, category: "Family", phoneNumber: "+2348000000002", senderGroup: "bride",
    // None of these may change from the browser.
    userId: String(other._id), slug: "stolen-slug", checkInToken: "attacker-token", hasRSVPed: true, rsvpRevision: 99, checkedIn: true, checkedInAt: new Date(),
    whatsappStatus: "delivered", whatsappMessageId: "wamid.fake", createdBy: String(other._id), _id: String(new mongoose.Types.ObjectId()),
  });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const saved = await Invitation.findById(link._id).lean();
  assert.equal(saved.guestName, "Renamed guest"); assert.equal(saved.greeting, "Hello"); assert.equal(saved.customMessage, "See you there");
  assert.equal(saved.allowedGuests, 3); assert.equal(saved.category, "Family"); assert.equal(saved.phoneNumber, "+2348000000002");
  assert.equal(saved.senderGroup, "bride"); assert.equal(saved.createdByPartner, "bride");
  for (const field of ["userId", "slug", "checkInToken", "hasRSVPed", "rsvpRevision", "checkedIn", "checkedInAt", "whatsappStatus", "whatsappMessageId", "createdBy"]) {
    assert.deepEqual(saved[field], before[field], `${field} must not change`);
  }
  // Another couple cannot edit it; bad values are refused without changing anything.
  assert.equal((await as(request(server).put(`/invitations/${link._id}`), other).send({ guestName: "Hijacked" })).status, 404);
  for (const body of [{ senderGroup: "admin" }, { allowedGuests: 0 }, { allowedGuests: 2.5 }, { guestName: "" }, { guestName: { $gt: "" } }, { customMessage: "x".repeat(171) }]) {
    assert.equal((await as(request(server).put(`/invitations/${link._id}`), owner).send(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await Invitation.findById(link._id).lean()).guestName, "Renamed guest");
  // An unpaid account still cannot edit links.
  const unpaid = await couple("links-unpaid@example.test", { tier: "unpaid" });
  const unpaidLink = await Invitation.create({ userId: unpaid._id, guestName: "Unpaid guest", slug: "unpaid-guest-link", greeting: "Dear", customMessage: "Join us" });
  assert.equal((await as(request(server).put(`/invitations/${unpaidLink._id}`), unpaid).send({ guestName: "Changed" })).status, 403);
});

test("the one Templates picker saves an original design or a library design, and returns to the original card", async () => {
  const couple1 = await couple("picker@example.test", { tier: "free", cardTheme: "custom", customCardBg: "/Free Plan Vowlink/sample.webp", customTextSizeTitle: 1.3 });
  const put = (design) => as(request(server).put("/auth/invite-design"), couple1).send({ design });
  const original = await put({ template: "original-stardust", accent: "#a8566a", font: "signature", tone: "dark", opening: "modern" });
  assert.equal(original.status, 200, JSON.stringify(original.body));
  assert.equal(original.body.design.template, "original-stardust"); assert.equal(original.body.design.opening, "modern");
  assert.equal((await put({ template: "aurora", accent: "#1f3a5f", font: "classic", tone: "light", opening: "direct" })).status, 200);
  assert.equal((await put({ template: "not-a-design", accent: "#1f3a5f" })).status, 400);
  // Returning to the original card keeps its background and fine-tuning.
  assert.equal((await put(null)).status, 200);
  const saved = await User.findById(couple1._id).lean();
  assert.equal(saved.inviteDesign, undefined); assert.equal(saved.customCardBg, "/Free Plan Vowlink/sample.webp"); assert.equal(saved.customTextSizeTitle, 1.3);
});

test("guest page options: colours and maps on every plan, the footer hidden only on a paid plan, published pages unchanged until chosen", async () => {
  const classic = await couple("guest-page-classic@example.test", { tier: "free" });
  const unpaid = await couple("guest-page-unpaid@example.test", { tier: "unpaid" });
  await Invitation.create({ userId: classic._id, guestName: "Classic guest", slug: "classic-guest-page", greeting: "Dear", customMessage: "Join us", allowedGuests: 1 });
  // A published Classic page carries no options: the guest page keeps its old look.
  assert.equal((await request(server).get("/invitations/slug/classic-guest-page")).body.userId.guestPage, undefined);
  const save = (user, guestPage) => as(request(server).put("/auth/me"), user).send({ guestPage });
  assert.equal((await save(classic, { colours: true, directions: true, footer: "hidden" })).status, 200);
  assert.deepEqual((await request(server).get("/invitations/slug/classic-guest-page")).body.userId.guestPage, { colours: true, directions: true, footer: "hidden" });
  assert.equal((await save(unpaid, { colours: true, directions: true })).status, 200);
  const refused = await save(unpaid, { footer: "hidden" });
  assert.equal(refused.status, 402); assert.match(refused.body.message, /plan/);
  assert.equal((await save(unpaid, { footer: "shown" })).status, 200);
  for (const bad of [{ colours: "yes" }, { footer: "gone" }, { other: true }, ["colours"]]) assert.equal((await save(classic, bad)).status, 400, JSON.stringify(bad));
  assert.deepEqual((await User.findById(unpaid._id).lean()).guestPage, { colours: true, directions: true, footer: "shown" });
});

test("original gallery uploads are optimized, owned and limited to 3 / 10 / 25 without shrinking anyone's gallery", async () => {
  const sharp = require("sharp");
  const stored = [], removed = [];
  require("../services/mediaStorage").setMediaStorage({
    async upload(dataUri, { folder }) { const id = `${folder}/${crypto.randomUUID()}.${/^data:image\/(\w+);/.exec(dataUri)[1]}`; stored.push({ id, dataUri }); return { url: `https://media.example/${id}`, storageId: id }; },
    async destroy(id) { removed.push(id); },
  });
  const jpeg = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: { r: 180, g: 120, b: 60 } } }).jpeg({ quality: 95 })
    .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "6/1 27/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "3/1 23/1 0/1" } }).toBuffer();
  const image = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  const upload = (user) => as(request(server).post("/auth/gallery-photo"), user).send({ image });
  // Unpaid accounts cannot add photos; Classic can add three.
  const unpaid = await couple("upload-unpaid@example.test", { tier: "unpaid" });
  assert.equal((await upload(unpaid)).status, 403);
  const classic = await couple("upload-classic@example.test", { tier: "free" });
  const first = await upload(classic);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.ok(first.body.after < first.body.before); assert.equal(first.body.width, 2560);
  const meta = await sharp(Buffer.from(stored[0].dataUri.split(",")[1], "base64")).metadata();
  assert.equal(meta.format, "webp"); assert.equal(meta.exif, undefined);
  const urls = [first.body.url, (await upload(classic)).body.url, (await upload(classic)).body.url];
  assert.equal((await as(request(server).put("/auth/me"), classic).send({ galleryPhotos: urls })).status, 200);
  assert.equal((await upload(classic)).status, 409);
  // Another couple cannot save, or then delete, this couple's photo.
  const intruder = await couple("upload-intruder@example.test", { tier: "pro" });
  assert.equal((await as(request(server).put("/auth/me"), intruder).send({ galleryPhotos: [urls[0]] })).status, 400);
  assert.equal((await as(request(server).delete("/auth/gallery-photo"), intruder).send({ photoUrl: urls[0] })).status, 404);
  assert.equal(removed.length, 0);
  // Deleting an optimized upload removes its stored file by id.
  assert.equal((await as(request(server).delete("/auth/gallery-photo"), classic).send({ photoUrl: urls[2] })).status, 200);
  assert.deepEqual(removed, [stored[2].id]);
  // A couple who already had more photos than their plan now allows keeps them and can reorder.
  const legacy = Array.from({ length: 12 }, (_, i) => `https://res.cloudinary.com/demo/image/upload/v1/vowlink/couples/old-${i}.webp`);
  const plus = await couple("upload-plus-legacy@example.test", { tier: "plus", galleryPhotos: legacy });
  assert.equal((await as(request(server).put("/auth/me"), plus).send({ galleryPhotos: [...legacy].reverse() })).status, 200);
  assert.equal((await User.findById(plus._id).lean()).galleryPhotos.length, 12);
  assert.equal((await upload(plus)).status, 409);
  // Files that are not real images are refused before storage.
  const fake = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(80, 3)]).toString("base64")}`;
  const pro = await couple("upload-pro@example.test", { tier: "pro" });
  assert.equal((await as(request(server).post("/auth/gallery-photo"), pro).send({ image: fake })).status, 400);
  assert.equal((await as(request(server).post("/auth/gallery-photo"), pro).send({ image, extra: 1 })).status, 400);
  assert.equal(stored.length, 3);
});

test("check-in mode: the couple checks guests in with their own account, ushers keep PIN access, and each pass enters once", async () => {
  const RSVP = require("../models/RSVP");
  const bcrypt = require("bcryptjs");
  const pinHash = await bcrypt.hash("4321", 4);
  const pro = await couple("checkin-pro@example.test", { tier: "pro", checkInPinHash: pinHash, checkInPinUpdatedAt: new Date() });
  const plus = await couple("checkin-plus@example.test", { tier: "plus" });
  const free = await couple("checkin-free@example.test", { tier: "free" });
  const other = await couple("checkin-other@example.test", { tier: "pro" });
  const guest = async (owner, name, attending = "Yes", party = 2) => {
    const invitation = await Invitation.create({ userId: owner._id, createdBy: owner._id, guestName: name, slug: `ci-${crypto.randomBytes(6).toString("hex")}`, greeting: "Dear", customMessage: "Join us", allowedGuests: 3, checkInToken: crypto.randomBytes(16).toString("hex") });
    if (attending) await RSVP.create({ invitationId: invitation._id, currentKey: String(invitation._id), guestName: name, phone: "08000000000", attending, numberOfGuests: attending === "Yes" ? party : 0 });
    return invitation;
  };
  const ada = await guest(pro, "Ada Guest"), bola = await guest(pro, "Bola Guest", "Yes", 1), declined = await guest(pro, "Declined Guest", "No"), silent = await guest(pro, "Silent Guest", null);
  const plusGuest = await guest(plus, "Plus Guest"), foreign = await guest(other, "Other Wedding Guest");

  // Check-in mode: Plus and Pro only. The couple can search on Plus, like Your events; staff mode (seating, ushers) is Pro.
  assert.equal((await as(request(server).get("/invitations/check-in/organizer/summary"), free)).status, 403);
  assert.equal((await as(request(server).post("/invitations/check-in/staff/search").send({ eventId: String(free._id) }), free)).status, 403, "no search on Classic");
  const plusSummary = await as(request(server).get("/invitations/check-in/organizer/summary"), plus);
  assert.equal(plusSummary.status, 200); assert.equal(plusSummary.body.staffMode, false); assert.equal(plusSummary.body.search, true);
  const plusSearch = await as(request(server).post("/invitations/check-in/staff/search").send({ eventId: String(plus._id), status: "all" }), plus);
  assert.equal(plusSearch.status, 200); assert.equal(plusSearch.body.invitations.length, 1);

  // The Plus couple scans a pass with their own session: no PIN, recorded as the couple.
  const plusScan = await as(request(server).post(`/invitations/check-in/${plusGuest.checkInToken}`).send({ eventId: String(plus._id) }), plus);
  assert.equal(plusScan.status, 200); assert.equal(plusScan.body.invitation.checkedInVia, "couple"); assert.equal(plusScan.body.invitation.confirmedGuests, 2);
  // Plus couple: undo and check in by hand from the list.
  assert.equal((await as(request(server).patch(`/invitations/check-in/staff/${plusGuest._id}/undo`).send({}), plus)).body.invitation.checkedIn, false);
  const plusManual = await as(request(server).post(`/invitations/check-in/staff/${plusGuest._id}`).send({}), plus);
  assert.equal(plusManual.status, 200); assert.equal(plusManual.body.invitation.checkedInVia, "couple");

  // Pro couple: search without a PIN, manual check-in, undo, all recorded as the couple.
  const search = await as(request(server).post("/invitations/check-in/staff/search").send({ eventId: String(pro._id), query: "guest", status: "all" }), pro);
  assert.equal(search.status, 200); assert.equal(search.body.invitations.length, 4);
  assert.equal((await as(request(server).post("/invitations/check-in/staff/search").send({ eventId: String(pro._id), query: "(.*" }), pro)).status, 200, "search text is literal");
  const manual = await as(request(server).post(`/invitations/check-in/staff/${bola._id}`).send({}), pro);
  assert.equal(manual.status, 200); assert.equal(manual.body.invitation.checkedInVia, "couple"); assert.equal(String(manual.body.invitation.checkedInBy), String(pro._id));
  const undone = await as(request(server).patch(`/invitations/check-in/staff/${bola._id}/undo`).send({}), pro);
  assert.equal(undone.status, 200); assert.equal(undone.body.invitation.checkedIn, false);

  // Simultaneous scans of one pass from two devices: exactly one entry.
  const [first, second, third] = await Promise.all([1, 2, 3].map(() => as(request(server).post(`/invitations/check-in/${ada.checkInToken}`).send({ eventId: String(pro._id) }), pro)));
  assert.deepEqual([first, second, third].map((r) => r.status), [200, 200, 200]);
  assert.equal([first, second, third].filter((r) => !r.body.duplicate).length, 1);
  const stored = await Invitation.findById(ada._id);
  assert.equal(stored.checkInHistory.filter((item) => item.action === "checked_in").length, 1);
  // A later duplicate scan says so.
  assert.equal((await as(request(server).post(`/invitations/check-in/${ada.checkInToken}`), pro)).body.duplicate, true);

  // Ineligible, invalid and cross-event passes.
  assert.equal((await as(request(server).post(`/invitations/check-in/${declined.checkInToken}`), pro)).status, 409);
  assert.equal((await as(request(server).post(`/invitations/check-in/${silent.checkInToken}`), pro)).status, 409);
  assert.equal((await as(request(server).post("/invitations/check-in/not-a-real-token"), pro)).status, 404);
  const cross = await as(request(server).post(`/invitations/check-in/${foreign.checkInToken}`).send({ eventId: String(pro._id) }), pro);
  assert.equal(cross.status, 409); assert.match(cross.body.message, /different event/);
  assert.equal((await as(request(server).post(`/invitations/check-in/${foreign.checkInToken}`), pro)).status, 403, "another couple's pass needs that wedding's PIN");
  assert.equal((await as(request(server).post("/invitations/check-in/staff/search").send({ eventId: String(other._id) }), pro)).status, 403);
  assert.equal((await as(request(server).post(`/invitations/check-in/staff/${foreign._id}`).send({}), pro)).status, 403);
  assert.equal((await request(server).post(`/invitations/check-in/staff/${bola._id}`).send({})).status, 403, "no session and no PIN");

  // Ushers keep their PIN access, recorded as "pin".
  const access = await request(server).post(`/invitations/check-in/${bola.checkInToken}/access`).send({ pin: "4321" });
  assert.equal(access.status, 200);
  const usher = await request(server).post(`/invitations/check-in/staff/${bola._id}`).send({ accessToken: access.body.accessToken });
  assert.equal(usher.status, 200); assert.equal(usher.body.invitation.checkedInVia, "pin");
  assert.equal((await request(server).post(`/invitations/check-in/${bola.checkInToken}/access`).send({ pin: "0000" })).status, 403);
  assert.equal(access.body.search, true, "Pro ushers can search");
  // Plus ushers: the PIN unlocks scanning; usher guest search is Pro.
  assert.equal((await as(request(server).put("/auth/check-in-pin").send({ pin: "8642" }), plus)).status, 200);
  const plusRecheck = await as(request(server).patch(`/invitations/check-in/staff/${plusGuest._id}/undo`).send({}), plus);
  assert.equal(plusRecheck.status, 200);
  const plusAccess = await request(server).post(`/invitations/check-in/${plusGuest.checkInToken}/access`).send({ pin: "8642" });
  assert.equal(plusAccess.status, 200); assert.equal(plusAccess.body.search, false);
  const plusUsherScan = await request(server).post(`/invitations/check-in/${plusGuest.checkInToken}`).send({ accessToken: plusAccess.body.accessToken, eventId: String(plus._id) });
  assert.equal(plusUsherScan.status, 200); assert.equal(plusUsherScan.body.invitation.checkedInVia, "pin");
  const plusUsherSearch = await request(server).post("/invitations/check-in/staff/search").send({ eventId: String(plus._id), accessToken: plusAccess.body.accessToken });
  assert.equal(plusUsherSearch.status, 403); assert.equal(plusUsherSearch.body.code, "USHER_SEARCH_PRO");
  assert.equal((await as(request(server).put("/auth/check-in-pin").send({ pin: "8642" }), free)).status, 403, "no usher PIN on Classic");

  const totals = (await as(request(server).get("/invitations/check-in/organizer/summary"), pro)).body.totals;
  assert.deepEqual({ ...totals }, { eligible: 2, checkedIn: 2, expectedPeople: 3, arrivedPeople: 3, byCouple: 1, byUsher: 1 });
});

test("Settings media: real files only, optimized, owned, safely replaced, and only safe addresses saved", async () => {
  const sharp = require("sharp");
  const stored = [], removed = [];
  require("../services/mediaStorage").setMediaStorage({
    async upload(dataUri, { folder, kind = "image" }) {
      assert.ok(dataUri.startsWith("data:"), "storage only ever receives checked file contents");
      const id = `${folder}/${crypto.randomUUID()}`; stored.push({ id, dataUri, kind }); return { url: `https://media.example/${id}`, storageId: id };
    },
    async destroy(id, { kind = "image" } = {}) { removed.push({ id, kind }); },
  });
  const plus = await couple("media-plus@example.test", { tier: "plus", musicUrl: "https://legacy.example/old-song.mp3", couplePhotoUrl: "https://res.cloudinary.com/demo/image/upload/v1/vowlink/couples/old.jpg" });
  const classic = await couple("media-classic@example.test", { tier: "free" });
  const intruder = await couple("media-intruder@example.test", { tier: "pro" });
  const photo = await sharp({ create: { width: 3200, height: 2400, channels: 3, background: { r: 200, g: 160, b: 120 } } }).jpeg({ quality: 95 })
    .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "6/1 27/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "3/1 23/1 0/1" } }).toBuffer();
  const photoUri = `data:image/jpeg;base64,${photo.toString("base64")}`;
  const media = (user, body) => as(request(server).post("/auth/media"), user).send(body);

  // Couple photo: optimized with the photo profile, no location data.
  const portrait = await media(plus, { purpose: "couplePhoto", file: photoUri });
  assert.equal(portrait.status, 200, JSON.stringify(portrait.body));
  assert.equal(portrait.body.width, 2560); assert.ok(portrait.body.after < portrait.body.before);
  const portraitMeta = await sharp(Buffer.from(stored.at(-1).dataUri.split(",")[1], "base64")).metadata();
  assert.equal(portraitMeta.format, "webp"); assert.equal(portraitMeta.exif, undefined);
  // Card background: the artwork profile keeps full colour detail for lettering.
  const art = await sharp({ create: { width: 1216, height: 1160, channels: 3, background: "#fbf6ea" } })
    .composite([{ input: Buffer.from('<svg width="1216" height="1160"><text x="80" y="580" font-size="64" fill="#7a1f2b">Ada &amp; Tobi</text></svg>') }]).png().toBuffer();
  const background = await media(classic, { purpose: "cardBackground", file: `data:image/png;base64,${art.toString("base64")}` });
  assert.equal(background.status, 200, JSON.stringify(background.body));
  // Old pages posting to /upload still work, with the same checks.
  assert.equal((await as(request(server).post("/auth/upload"), classic).send({ file: `data:image/png;base64,${art.toString("base64")}` })).status, 200);

  // Plans: couple photo and music stay Plus and Pro.
  assert.equal((await media(classic, { purpose: "couplePhoto", file: photoUri })).status, 403);
  // Music: real audio only.
  const mp3 = Buffer.concat([Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00", "latin1"), Buffer.alloc(2048, 0x11)]);
  const song = await media(plus, { purpose: "music", file: `data:audio/mpeg;base64,${mp3.toString("base64")}` });
  assert.equal(song.status, 200, JSON.stringify(song.body)); assert.equal(stored.at(-1).kind, "audio");
  for (const bad of [
    { purpose: "music", file: `data:audio/mpeg;base64,${Buffer.from("<script>alert(1)</script>").toString("base64")}` },
    { purpose: "couplePhoto", file: `data:image/jpeg;base64,${Buffer.from("not really a jpeg at all").toString("base64")}` },
    { purpose: "couplePhoto", file: `data:image/png;base64,${photo.toString("base64")}` },
    { purpose: "cardBackground", file: "https://evil.example/image.png" },
    { purpose: "cardBackground", file: "data:image/svg+xml;base64,PHN2Zy8+" },
    { purpose: "nope", file: photoUri },
    { purpose: "couplePhoto", file: photoUri, folder: "../../other" },
  ]) assert.equal((await media(plus, bad)).status, 400, JSON.stringify(bad).slice(0, 80));
  // A tiny or malformed image is refused by decoding.
  const tiny = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#000" } }).png().toBuffer();
  assert.equal((await media(plus, { purpose: "couplePhoto", file: `data:image/png;base64,${tiny.toString("base64")}` })).status, 400);

  // Saving addresses: own uploads, listed soundtracks, Spotify and built-in files only.
  const save = (user, body) => as(request(server).put("/auth/me"), user).send(body);
  assert.equal((await save(plus, { couplePhotoUrl: portrait.body.url, musicUrl: song.body.url })).status, 200);
  assert.equal((await save(intruder, { couplePhotoUrl: portrait.body.url })).status, 400, "another couple's upload");
  for (const musicUrl of ["javascript:alert(1)", "https://evil.example/track.mp3", "http://open.spotify.com/track/abc", "//evil.example/a.mp3", "data:audio/mpeg;base64,SUQz"])
    assert.equal((await save(intruder, { musicUrl })).status, 400, musicUrl);
  assert.equal((await save(intruder, { musicUrl: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" })).status, 200);
  assert.equal((await save(intruder, { musicUrl: "https://en.freepd.cn/api/music/526f6d616e63652f4c6f76656c79205069616e6f20536f6e672e6d7033" })).status, 200);
  for (const pageBgTemplate of ["/../secret.webp", "https://evil.example/bg.webp", "//evil.example/bg.webp", "/templates/x.html"])
    assert.equal((await save(intruder, { pageBgTemplate })).status, 400, pageBgTemplate);
  assert.equal((await save(intruder, { pageBgTemplate: "/templates/Cream Floral Elegance.webp" })).status, 200);
  assert.equal((await save(intruder, { cardTheme: "custom", customCardBg: background.body.url })).status, 400, "another couple's artwork");

  // Existing values keep working: a legacy couple's old address can be re-saved unchanged.
  const legacy = await couple("media-legacy@example.test", { tier: "pro", musicUrl: "https://legacy.example/old-song.mp3" });
  assert.equal((await save(legacy, { musicUrl: "https://legacy.example/old-song.mp3", partner1Name: "Ada" })).status, 200);

  // Replacing the couple photo deletes the previous upload; legacy files are never deleted.
  const second = await media(plus, { purpose: "couplePhoto", file: photoUri });
  assert.equal((await save(plus, { couplePhotoUrl: second.body.url })).status, 200);
  assert.ok(removed.some((item) => `https://media.example/${item.id}` === portrait.body.url));
  assert.equal((await save(plus, { musicUrl: "" })).status, 200);
  assert.ok(removed.some((item) => item.kind === "audio"));
  assert.ok(!removed.some((item) => item.id.includes("old")));
  const owner = await User.findById(plus._id).select("+mediaUploads");
  assert.deepEqual(owner.mediaUploads.map((item) => item.url), [second.body.url]);
});

test("wedding wishes: the couple approves, hides, removes and restores; earlier wishes stay shown; nobody else can moderate", async () => {
  const RSVP = require("../models/RSVP");
  const owner = await couple("wishes-owner@example.test", { tier: "plus" });
  const stranger = await couple("wishes-stranger@example.test", { tier: "pro" });
  const invite = async (name) => Invitation.create({ userId: owner._id, createdBy: owner._id, guestName: name, slug: `wish-${crypto.randomBytes(6).toString("hex")}`, greeting: "Dear", customMessage: "Join us", allowedGuests: 2 });
  const [early, later, quiet] = [await invite("Early Guest"), await invite("Later Guest"), await invite("Quiet Guest")];
  // A wish left before moderation existed: no status at all.
  await RSVP.create({ invitationId: early._id, currentKey: String(early._id), guestName: "Early Guest", phone: "08000000001", attending: "Yes", numberOfGuests: 1, message: "So happy for you!" });
  const reply = (invitation, message) => request(server).post("/rsvps").set("X-Forwarded-For", `10.9.${crypto.randomInt(255)}.${crypto.randomInt(255)}`).send({ invitationId: String(invitation._id), guestName: invitation.guestName, phone: "08000000002", attending: "Yes", numberOfGuests: 1, message });
  assert.equal((await reply(later, "Congratulations!")).status, 201);
  assert.equal((await reply(quiet, "")).status, 201);
  const wall = async () => (await request(server).get(`/invitations/slug/${early.slug}/wishes`)).body.map((wish) => wish.message).sort();
  // Approval off (the default): everything shows, as before.
  assert.deepEqual(await wall(), ["Congratulations!", "So happy for you!"]);
  const list = async (user = owner) => as(request(server).get("/invitations/wishes"), user);
  let response = await list();
  assert.equal(response.status, 200); assert.equal(response.body.requireApproval, false);
  assert.equal(response.body.wishes.length, 2, "replies without a message are not wishes");
  const id = (name) => response.body.wishes.find((wish) => wish.guestName === name).id;
  const moderate = (wishId, status, user = owner) => as(request(server).patch(`/invitations/wishes/${wishId}`), user).send({ status });
  // Only the couple: another couple and a bad status are refused.
  assert.equal((await list(stranger)).body.wishes.length, 0);
  assert.equal((await moderate(id("Later Guest"), "hidden", stranger)).status, 404);
  assert.equal((await moderate(id("Later Guest"), "deleted")).status, 400);
  assert.equal((await request(server).patch(`/invitations/wishes/${id("Later Guest")}`).send({ status: "hidden" })).status, 401);
  // Hide, then remove; the RSVP and its message are kept.
  assert.equal((await moderate(id("Later Guest"), "hidden")).status, 200);
  assert.deepEqual(await wall(), ["So happy for you!"]);
  assert.equal((await moderate(id("Early Guest"), "removed")).status, 200);
  assert.deepEqual(await wall(), []);
  assert.equal((await RSVP.findById(id("Early Guest"))).message, "So happy for you!");
  // Restore brings it back.
  assert.equal((await moderate(id("Early Guest"), "pending")).status, 200);
  assert.deepEqual(await wall(), ["So happy for you!"]);
  // Approval on: a restored or new wish waits; approved ones show; earlier unreviewed wishes keep showing.
  assert.equal((await as(request(server).put("/invitations/wishes/settings"), owner).send({ requireApproval: true })).status, 200);
  assert.equal((await as(request(server).put("/invitations/wishes/settings"), owner).send({ requireApproval: "yes" })).status, 400);
  assert.deepEqual(await wall(), []);
  assert.equal((await moderate(id("Early Guest"), "approved")).status, 200);
  assert.equal((await reply(quiet, "Can't wait!")).status, 201);
  assert.deepEqual(await wall(), ["So happy for you!"], "a new wish waits for approval");
  response = await list();
  assert.equal(response.body.wishes.find((wish) => wish.guestName === "Quiet Guest").status, "pending");
  assert.equal((await moderate(id("Quiet Guest"), "approved")).status, 200);
  assert.deepEqual(await wall(), ["Can't wait!", "So happy for you!"]);
  // A guest editing an approved wish sends it back for review; an unchanged reply keeps it.
  assert.equal((await reply(quiet, "Can't wait to dance!")).status, 201);
  assert.deepEqual(await wall(), ["So happy for you!"]);
  assert.equal((await moderate(id("Quiet Guest"), "approved")).status, 200);
  assert.equal((await reply(quiet, "Can't wait to dance!")).status, 201);
  assert.deepEqual(await wall(), ["Can't wait to dance!", "So happy for you!"]);
});

test("wedding postpone and cancel: guest notices, cancelled weddings stop replies, purchases and sends, and everything can be undone", async () => {
  const owner = await couple("status-owner@example.test", { tier: "pro", weddingDate: new Date("2031-06-01T00:00:00Z"), registryEnabled: true, registryBankName: "Synthetic Bank" });
  const invitation = await Invitation.create({ userId: owner._id, createdBy: owner._id, guestName: "Status Guest", slug: `status-${crypto.randomBytes(6).toString("hex")}`, greeting: "Dear", customMessage: "Join us", allowedGuests: 2 });
  const status = (body, user = owner) => as(request(server).put("/auth/wedding-status"), user).send(body);
  const page = async () => (await request(server).get(`/invitations/slug/${invitation.slug}`)).body;
  const reply = () => request(server).post("/rsvps").set("X-Forwarded-For", `10.9.${crypto.randomInt(255)}.${crypto.randomInt(255)}`).send({ invitationId: String(invitation._id), guestName: "Status Guest", phone: "08000000003", attending: "Yes", numberOfGuests: 1 });
  // Untouched weddings look exactly as before.
  let guest = await page();
  assert.equal(guest.lifecycle.state, "active"); assert.equal(guest.lifecycle.notice, "");
  assert.equal(guest.userId.weddingLifecycle, undefined);
  // Validation.
  for (const bad of [{ status: "gone" }, { status: "postponed" }, { status: "postponed", weddingDate: "2020-01-01" }, { status: "postponed", weddingDate: "not-a-date" }, { status: "cancelled", note: "x".repeat(501) }, { status: "active", extra: 1 }])
    assert.equal((await status(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await request(server).put("/auth/wedding-status").send({ status: "cancelled" })).status, 401);
  // Postponed to a new date: notice, RSVPs still open, previous date kept, wedding-day email re-armed.
  await User.updateOne({ _id: owner._id }, { $set: { weddingEmailSent: true } });
  let response = await status({ status: "postponed", weddingDate: "2031-09-12", note: "New venue too." });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.weddingLifecycle.status, "postponed");
  let saved = await User.findById(owner._id).lean();
  assert.equal(saved.weddingDate.toISOString().slice(0, 10), "2031-09-12");
  assert.equal(saved.weddingLifecycle.previousDate.toISOString().slice(0, 10), "2031-06-01");
  assert.equal(saved.weddingEmailSent, false);
  guest = await page();
  assert.equal(guest.lifecycle.state, "postponed"); assert.match(guest.lifecycle.notice, /new date/); assert.equal(guest.lifecycle.note, "New venue too.");
  assert.equal((await reply()).status, 201);
  // Postponed, date to be announced.
  response = await status({ status: "postponed", dateToBeAnnounced: true });
  assert.equal(response.status, 200); assert.equal((await page()).lifecycle.dateToBeAnnounced, true);
  // Cancelled: notice, no new replies, no gift details, no entry pass, no purchases or sends.
  response = await status({ status: "cancelled", note: "We are so sorry." });
  assert.equal(response.status, 200);
  assert.equal((await status({ status: "cancelled" })).status, 409);
  guest = await page();
  assert.equal(guest.lifecycle.state, "cancelled"); assert.equal(guest.lifecycle.rsvp, false);
  assert.equal(guest.userId.registryBankName, undefined); assert.equal(guest.checkInToken, undefined);
  const refused = await reply();
  assert.equal(refused.status, 403); assert.equal(refused.body.code, "WEDDING_CANCELLED");
  assert.equal((await as(request(server).post("/auth/upgrade/initialize"), owner).send({ tier: "pro" })).status, 409);
  // The RSVP already received and the wedding data are all still there.
  const RSVP = require("../models/RSVP");
  assert.ok(await RSVP.exists({ invitationId: invitation._id }));
  assert.ok(await Invitation.exists({ _id: invitation._id }));
  // Another couple's status is their own.
  const other = await couple("status-other@example.test", { tier: "plus" });
  assert.equal((await status({ status: "active" }, other)).status, 200);
  assert.equal((await page()).lifecycle.state, "cancelled");
  // Bringing it back restores everything.
  response = await status({ status: "active" });
  assert.equal(response.status, 200);
  guest = await page();
  assert.equal(guest.lifecycle.state, "active"); assert.equal(guest.userId.registryBankName, "Synthetic Bank");
  assert.equal((await reply()).status, 201);
});

test("wedding bulk import is checked on the server: preview, validation, duplicates, capacity, and the original CSV fields", async () => {
  const owner = await couple("bulk-owner@example.test", { tier: "plus" });
  await Invitation.create({ userId: owner._id, createdBy: owner._id, guestName: "Existing Guest", slug: `bulk-${crypto.randomBytes(6).toString("hex")}`, greeting: "Dear", customMessage: "Join us", allowedGuests: 2, phoneNumber: "2348011111111" });
  const bulk = (body, user = owner) => as(request(server).post("/invitations/bulk"), user).send(body);
  // The shape the wedding CSV page sends (Guest Name, Category, Allowed Guests, Greeting, Message, Phone, Sender Group).
  const guests = [
    { guestName: "Chidera Okonkwo", category: "Friend", rawCategory: "Friend", allowedGuests: 2, greeting: "Dear Chidera,", customMessage: "Dance with us!", phoneNumber: "09012345678", senderGroup: "bride" },
    { guestName: "existing  guest", category: "Guest", allowedGuests: 1, greeting: "", customMessage: "", phoneNumber: "", senderGroup: "general" },
    { guestName: "Chidera Okonkwo", category: "Friend", allowedGuests: 1, greeting: "", customMessage: "", phoneNumber: "", senderGroup: "groom" },
    { guestName: "", category: "Guest", allowedGuests: 1 },
    { guestName: "Big Family", category: "Family", allowedGuests: 40 },
    { guestName: "Bad Phone", category: "Guest", allowedGuests: 1, phoneNumber: "12" },
    { guestName: "Senator Marcus", category: "Dignitary", rawCategory: "Dignitary", allowedGuests: 1, customMessage: "x".repeat(200), senderGroup: "uncle" },
  ];
  const preview = await bulk({ guests, defaultGreeting: "Dear {name},", defaultCustomMessage: "Celebrate with us.", dryRun: true });
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  assert.deepEqual(preview.body.rows.map((row) => row.status), ["ready", "duplicate", "duplicate", "invalid", "invalid", "invalid", "ready"]);
  const { capacity, ...counts } = preview.body.summary;
  assert.deepEqual(counts, { rows: 7, ready: 2, invalid: 3, duplicate: 2, people: 3, fits: true, limitMessage: "" });
  // Plus on the original rule is measured in links (its bigger allowance): 1 now, 2 new, 3 of 100.
  assert.deepEqual(capacity, { unit: "links", current: 1, adding: 2, total: 3, limit: 100, remaining: 99, over: 0, people: { current: 2, adding: 3, total: 5 }, fits: true, limitMessage: "" });
  const marcus = preview.body.rows[6];
  assert.equal(marcus.category, "Guest"); assert.equal(marcus.senderGroup, "general");
  assert.ok(marcus.warnings.some((note) => /170/.test(note)) && marcus.warnings.some((note) => /Dignitary/.test(note)));
  assert.equal(await Invitation.countDocuments({ userId: owner._id }), 1, "a preview saves nothing");
  // Import: only the ready rows; skipped rows are listed.
  const saved = await bulk({ guests, defaultGreeting: "Dear {name},", defaultCustomMessage: "Celebrate with us." });
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  assert.equal(saved.body.count, 2); assert.equal(saved.body.skipped.length, 5);
  const chidera = await Invitation.findOne({ userId: owner._id, guestName: "Chidera Okonkwo" }).lean();
  assert.equal(chidera.phoneNumber, "2349012345678"); assert.equal(chidera.senderGroup, "bride"); assert.equal(chidera.allowedGuests, 2);
  const senator = await Invitation.findOne({ userId: owner._id, guestName: "Senator Marcus" }).lean();
  assert.equal(senator.greeting, "Dear Senator Marcus,"); assert.equal(senator.customMessage.length, 170);
  // Importing the same file again adds nothing.
  const again = await bulk({ guests });
  assert.equal(again.status, 400); assert.equal(again.body.summary.ready, 0);
  // Capacity: the plan's limit is checked on the server.
  const many = Array.from({ length: 120 }, (_, index) => ({ guestName: `Capacity Guest ${index}`, allowedGuests: 1 }));
  const full = await bulk({ guests: many, dryRun: true });
  assert.equal(full.body.summary.fits, false); assert.ok(full.body.summary.limitMessage);
  assert.equal((await bulk({ guests: many })).status, 403);
  // Plans and limits.
  // Import is on every paid plan now (20 Dec 2026); only an account with no plan is refused.
  assert.equal((await bulk({ guests: guests.slice(0, 1) }, await couple("bulk-classic@example.test", { tier: "free" }))).status, 201);
  assert.equal((await bulk({ guests: guests.slice(0, 1) }, await couple("bulk-unpaid@example.test"))).status, 403);
  assert.equal((await bulk({ guests: Array.from({ length: 501 }, (_, index) => ({ guestName: `G${index}` })), dryRun: true })).status, 400);
  assert.equal((await bulk({ guests, extra: true })).status, 400);
});

test("wedding timeline uses the event schedule rules: start and end, after midnight, time order, older timelines untouched", async () => {
  const owner = await couple("timeline-owner@example.test", { tier: "plus", timeline: [{ time: "Morning", title: "Old free-text time", description: "", icon: "ring" }] });
  const save = (timeline) => as(request(server).put("/auth/me"), owner).send({ timeline });
  // A timeline saved before the rules is never blocked when other settings are saved.
  const stored = (await User.findById(owner._id).lean()).timeline;
  assert.equal((await save(stored.map((item) => ({ ...item, _id: String(item._id) })))).status, 200);
  assert.equal((await User.findById(owner._id).lean()).timeline[0].time, "Morning");
  // New timelines are checked and stored in time order, with overnight moments last.
  let response = await save([
    { time: "22:00", title: "After party", icon: "mdi:party-popper", endTime: "02:00", endsNextDay: true },
    { time: "01:30", title: "Send-off", nextDay: true },
    { time: "14:00", title: "Ceremony", description: "St. Mary's", endTime: "15:30" },
  ]);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const timeline = (await User.findById(owner._id).lean()).timeline;
  assert.deepEqual(timeline.map((item) => item.title), ["Ceremony", "After party", "Send-off"]);
  assert.equal(timeline[1].endsNextDay, true); assert.equal(timeline[1].icon, "mdi:party-popper"); assert.equal(timeline[2].nextDay, true);
  for (const bad of [
    [{ time: "16:00", title: "Backwards", endTime: "15:00" }],
    [{ time: "16:00", title: "Same", endTime: "16:00" }],
    [{ time: "25:00", title: "Bad time" }],
    [{ time: "10:00", title: "" }],
    [{ time: "10:00", title: "Icon", icon: "<script>" }],
    [{ time: "10:00", title: "Extra", onclick: "x" }],
    Array.from({ length: 21 }, (_, index) => ({ time: "10:00", title: `Moment ${index}` })),
  ]) assert.equal((await save(bad)).status, 400, JSON.stringify(bad).slice(0, 60));
  // The guest page receives end times and overnight flags.
  const invitation = await Invitation.create({ userId: owner._id, createdBy: owner._id, guestName: "Timeline Guest", slug: `tl-${crypto.randomBytes(6).toString("hex")}`, greeting: "Dear", customMessage: "Join us", allowedGuests: 1 });
  const page = (await request(server).get(`/invitations/slug/${invitation.slug}`)).body;
  assert.equal(page.userId.timeline[1].endTime, "02:00");
});

test("wedding guest capacity: exact and over-limit imports, party sizes, plus-ones, simultaneous requests, upgrades and older allowances", async () => {
  const rows = (n, size = 1, prefix = "Cap") => Array.from({ length: n }, (_, index) => ({ guestName: `${prefix} ${index}`, allowedGuests: size }));
  const bulk = (user, guests, dryRun) => as(request(server).post("/invitations/bulk"), user).send({ guests, ...(dryRun ? { dryRun: true } : {}) });
  const add = (user, allowedGuests, name = `Solo ${crypto.randomBytes(3).toString("hex")}`) => as(request(server).post("/invitations"), user).send({ guestName: name, greeting: "Dear", customMessage: "Join us", allowedGuests });
  const people = async (user) => (await Invitation.find({ userId: user._id }).lean()).reduce((sum, item) => sum + item.allowedGuests, 0);

  // People-counted Classic (a plan bought after the cutover would carry this): 20 people, party sizes included.
  const classic = await couple("cap-classic@example.test", { tier: "free", planLimitModel: "people" });
  const exact = await bulk(classic, rows(10, 2), true);
  assert.equal(exact.body.summary.fits, true);
  assert.deepEqual(exact.body.summary.capacity, { unit: "people", current: 0, adding: 20, total: 20, limit: 20, remaining: 20, over: 0, people: { current: 0, adding: 20, total: 20 }, fits: true, limitMessage: "" });
  assert.equal((await bulk(classic, rows(10, 2))).status, 201, "exactly the limit is allowed");
  assert.equal(await people(classic), 20);
  // One more person, by import, by a new link, or by a bigger party, is refused and saves nothing.
  const over = await bulk(classic, rows(2, 1, "Extra"), true);
  assert.equal(over.body.summary.fits, false); assert.equal(over.body.summary.capacity.over, 2); assert.equal(over.body.summary.capacity.remaining, 0);
  const refused = await bulk(classic, rows(2, 1, "Extra"));
  assert.equal(refused.status, 403); assert.equal(refused.body.code, "GUEST_LIMIT_REACHED");
  assert.equal((await add(classic, 1)).status, 403);
  const first = await Invitation.findOne({ userId: classic._id }).lean();
  const grow = await as(request(server).put(`/invitations/${first._id}`), classic).send({ allowedGuests: 3 });
  assert.equal(grow.status, 403); assert.equal(grow.body.code, "GUEST_LIMIT_REACHED");
  assert.equal((await as(request(server).put(`/invitations/${first._id}`), classic).send({ allowedGuests: 1 })).status, 200, "smaller parties are always fine");
  assert.equal(await people(classic), 19);
  // Plus-ones add one person per link: 10 links would become 29 people.
  const plusOnes = await as(request(server).put("/auth/me"), classic).send({ plusOnePolicy: "plus_one_allowed" });
  assert.equal(plusOnes.status, 403); assert.equal(plusOnes.body.code, "GUEST_LIMIT_REACHED");
  assert.equal((await User.findById(classic._id).lean()).plusOnePolicy || "invitation_only", "invitation_only");
  // A file with only duplicates or invalid rows is not counted against anything.
  const dupes = await bulk(classic, [{ guestName: "Cap 0", allowedGuests: 2 }, { guestName: "", allowedGuests: 1 }], true);
  assert.equal(dupes.body.summary.ready, 0); assert.equal(dupes.body.summary.duplicate, 1); assert.equal(dupes.body.summary.invalid, 1);

  // Simultaneous requests cannot pass the limit together: 1 place left, 6 parallel requests.
  const racer = await couple("cap-race@example.test", { tier: "free", planLimitModel: "people" });
  await bulk(racer, rows(19, 1, "Seat"));
  const race = await Promise.all([add(racer, 1), add(racer, 1), bulk(racer, [{ guestName: "Racer A", allowedGuests: 1 }]), bulk(racer, [{ guestName: "Racer B", allowedGuests: 1 }]), add(racer, 1), bulk(racer, [{ guestName: "Racer C", allowedGuests: 1 }])]);
  assert.equal(race.filter((response) => response.status === 201).length, 1, JSON.stringify(race.map((response) => response.status)));
  assert.equal(await people(racer), 20);
  // Party-size raises racing each other: only as many as fit succeed.
  const racerLinks = await Invitation.find({ userId: racer._id }).limit(3).lean();
  await Invitation.deleteMany({ userId: racer._id, guestName: /Racer|Solo/ });
  await Invitation.deleteOne({ _id: (await Invitation.findOne({ userId: racer._id, _id: { $nin: racerLinks.map((item) => item._id) } }).lean())._id });
  assert.equal(await people(racer), 18);
  const raises = await Promise.all(racerLinks.map((link) => as(request(server).put(`/invitations/${link._id}`), racer).send({ allowedGuests: 2 })));
  assert.equal(raises.filter((response) => response.status === 200).length, 2, JSON.stringify(raises.map((response) => response.status)));
  assert.equal(await people(racer), 20);

  // Upgrading raises the limit straight away.
  await User.updateOne({ _id: classic._id }, { $set: { tier: "plus" } });
  const upgraded = await User.findById(classic._id);
  assert.equal((await bulk(upgraded, rows(81, 1, "Plus"))).status, 201);
  assert.equal(await people(upgraded), 100);
  assert.equal((await add(upgraded, 1)).status, 403);

  // Older (original rule) Classic keeps whichever is bigger (D3): one link of any size, or 20 people over several links.
  const older = await couple("cap-older@example.test", { tier: "free" });
  assert.equal((await add(older, 30)).status, 201, "one big link is the original Classic allowance");
  const blocked = await bulk(older, rows(1, 1, "Second"), true);
  assert.equal(blocked.body.summary.fits, false); assert.equal(blocked.body.summary.capacity.unit, "people"); assert.equal(blocked.body.summary.capacity.over, 11);
  const older2 = await couple("cap-older2@example.test", { tier: "free" });
  assert.equal((await bulk(older2, rows(4, 5))).status, 201, "20 people across several links");
  assert.equal((await bulk(older2, rows(1, 1, "More"))).status, 403);
  // Older Plus keeps 100 links even with big parties; no existing guest or RSVP is ever removed.
  const olderPlus = await couple("cap-older-plus@example.test", { tier: "plus" });
  assert.equal((await bulk(olderPlus, rows(60, 3))).status, 201);
  const olderReview = await bulk(olderPlus, rows(40, 3, "Next"), true);
  assert.equal(olderReview.body.summary.fits, true); assert.equal(olderReview.body.summary.capacity.unit, "links"); assert.equal(olderReview.body.summary.capacity.total, 100);
  assert.equal((await bulk(olderPlus, rows(41, 1, "Too"), true)).body.summary.fits, false);
  assert.equal(await Invitation.countDocuments({ userId: olderPlus._id }), 60);
});

test("a send pack and its credits are saved together, once, even when saving is interrupted", async () => {
  const credits = require("../utils/whatsappCredits"), Purchase = require("../models/WhatsAppSendPackPurchase");
  const user = await couple("pack-atomic@example.test", { tier: "pro" });
  const pack = credits.getWhatsAppSendPack("whatsapp_100"), reference = "synthetic-pack-atomic";
  const apply = () => credits.applyWhatsAppSendPackPurchase({ userId: user._id, reference, pack });
  const extra = async () => (await User.findById(user._id).lean()).whatsappCloudExtraSends || 0;
  const update = User.findByIdAndUpdate;
  User.findByIdAndUpdate = () => { throw new Error("Synthetic interruption"); };
  try { await assert.rejects(apply(), /Synthetic interruption/); } finally { User.findByIdAndUpdate = update; }
  assert.equal(await Purchase.countDocuments({ reference }), 0, "no purchase is left without its credits");
  const results = await Promise.all([apply(), apply(), apply()]);
  assert.equal(results.filter((result) => !result.alreadyApplied).length, 1);
  assert.equal(await extra(), 100);
});

test("a wedding plan payment interrupted before the plan changed is finished once", async () => {
  const { applyLegacyPlanPayment } = require("../services/legacyPlanPayments"), Purchase = require("../models/LegacyPlanPurchase");
  await Purchase.init();
  for (const [name, tierNow] of [["before-grant", "unpaid"], ["after-grant", "pro"]]) {
    const user = await couple(`interrupted-${name}@example.test`, { tier: tierNow });
    const reference = `synthetic-${name}`;
    await Purchase.create({ userId: user._id, reference, kind: "first", tier: "pro", tierBefore: "unpaid", amountKobo: 500000, pricingVersion: "synthetic", verifiedVia: "verify", paidAt: new Date() });
    const pay = (via) => applyLegacyPlanPayment({ user, transaction: { reference, amount: 500000, metadata: {} }, tier: "pro", via });
    await assert.rejects(pay("webhook"), (error) => error.statusCode === 503, "a payment just recorded is left to finish");
    await Purchase.collection.updateOne({ reference }, { $set: { createdAt: new Date(Date.now() - 10 * 60 * 1000) } });
    assert.equal((await pay("webhook")).outcome, "applied");
    assert.equal((await User.findById(user._id).lean()).tier, "pro");
    assert.equal((await Purchase.findOne({ reference }).lean()).status, "applied");
    assert.equal((await pay("webhook")).outcome, "already_recorded");
  }
});

test("guests sharing one network can all reply, while one invitation is still limited", async () => {

  const reply = (invitationId) => request(server).post("/rsvps").set("X-Forwarded-For", "203.0.113.9").send({ invitationId: String(invitationId), guestName: "Guest", phone: "+2348000000000", attending: "Maybe" });
  const ids = Array.from({ length: 8 }, () => new mongoose.Types.ObjectId());
  for (const id of ids) assert.equal((await reply(id)).status, 400, "each invitation has its own allowance");
  for (let attempt = 0; attempt < 4; attempt++) assert.equal((await reply(ids[0])).status, 400);
  assert.equal((await reply(ids[0])).status, 429);
});

test("deleting an account erases its events' guests, replies and photos, and keeps payment records", async () => {
  const bcrypt = require("bcryptjs"), oid = () => new mongoose.Types.ObjectId();
  const media = require("../services/mediaStorage"), removed = [];
  const models = Object.fromEntries(["EventWorkspace", "WorkspaceInvitation", "RSVP", "LegacyPlanPurchase", "ModerationCase"].map((name) => [name, require(`../models/${name}`)]));
  const { EventWorkspace, WorkspaceInvitation, RSVP, LegacyPlanPurchase, ModerationCase } = models;
  await Promise.all(Object.values(models).map((model) => model.init()));
  process.env.CLOUDINARY_CLOUD_NAME = "synthetic";
  const url = (folder) => `https://res.cloudinary.com/synthetic/image/upload/v1/${folder}.jpg`;
  const other = await couple("keeps@example.test", { galleryPhotos: [url("vowlink/couples/shared")] });
  const owner = await couple("erase@example.test", { password: await bcrypt.hash("Synthetic123!", 4) });
  await User.updateOne({ _id: owner._id }, { $set: {
    galleryPhotos: [url("vowlink/couples/older"), url("vowlink/couples/shared"), url(`vowlink/couples/${other._id}/gallery/theirs`), url("vowlink/vendors/portfolio")],
    mediaUploads: [{ url: url("x"), storageId: "synthetic-music", kind: "audio", purpose: "music" }] } });
  // Two events: one ordinary, one an admin has restricted (kept as evidence).
  const event = (title, extra = {}) => EventWorkspace.collection.insertOne({ _id: oid(), ownerUserId: owner._id, type: "birthday", dataSource: "workspace", shared: { title },
    gallery: { photos: [{ url: url("g"), storageId: `synthetic-${title}` }] }, gifts: { enabled: true }, invitationSettings: { published: true }, ...extra }).then((result) => result.insertedId);
  const open = await event("open"), held = await event("held", { adminRestriction: { restricted: true, at: new Date() } });
  for (const workspaceId of [open, held]) {
    await WorkspaceInvitation.collection.insertOne({ workspaceId, userId: owner._id, guestName: "Synthetic guest", slug: String(oid()), creationKey: String(oid()) });
    await RSVP.collection.insertOne({ workspaceId, invitationId: oid(), guestName: "Synthetic guest", phone: "+2340000000000" });
  }
  await LegacyPlanPurchase.create({ userId: owner._id, reference: "synthetic-kept", kind: "first", tier: "pro", amountKobo: 500000, pricingVersion: "synthetic", verifiedVia: "verify" });
  let broken = true;
  media.setMediaStorage({ async destroy(id) { if (broken) throw new Error("Synthetic storage failure"); removed.push(id); } });
  const remove = () => as(request(server).delete("/auth/delete-account"), owner).send({ confirmPassword: "Synthetic123!" });
  try {
    assert.equal((await remove()).status, 502, "a storage failure leaves the account to be deleted again");
    assert.ok(await User.findById(owner._id));
    assert.equal(await WorkspaceInvitation.countDocuments({ workspaceId: open }), 1);
    broken = false;
    assert.equal((await remove()).status, 200);
  } finally { media.setMediaStorage(null); }
  assert.deepEqual(removed.sort(), ["synthetic-music", "synthetic-open", "vowlink/couples/older"], "only this account's own files");
  assert.equal(await User.findById(owner._id), null);
  assert.equal(await WorkspaceInvitation.countDocuments({ workspaceId: open }), 0);
  assert.equal(await RSVP.countDocuments({ workspaceId: open }), 0);
  const shell = await EventWorkspace.collection.findOne({ _id: open });
  assert.equal(shell.gallery, undefined); assert.equal(shell.gifts, undefined); assert.equal(shell.invitationSettings.published, false);
  assert.equal(await WorkspaceInvitation.countDocuments({ workspaceId: held }), 1);
  assert.equal(await RSVP.countDocuments({ workspaceId: held }), 1);
  assert.equal(await LegacyPlanPurchase.countDocuments({ reference: "synthetic-kept" }), 1);
  assert.ok(await User.findById(other._id));
});

test("an event-only account can delete itself with its password; staff accounts cannot", async () => {
  const bcrypt = require("bcryptjs"), password = await bcrypt.hash("Synthetic123!", 4);
  const account = (email, extra = {}) => User.create({ email, password, displayName: "Organizer", accountMode: "events", ...extra });
  const organizer = await account("events-only@example.test"), staff = await account("staff-delete@example.test", { role: "admin", adminRoles: ["support"] });
  const remove = (user, confirmPassword) => as(request(server).delete("/accounts"), user).send({ confirmPassword });
  assert.equal((await remove(organizer, "wrong")).status, 400);
  assert.equal((await remove(organizer)).status, 400);
  assert.equal((await remove(staff, "Synthetic123!")).status, 409);
  assert.equal((await remove(organizer, "Synthetic123!")).status, 200);
  assert.equal(await User.findById(organizer._id), null);
  assert.ok(await User.findById(staff._id));
});
