// Real MongoDB (replica set) integration tests for the vendor marketplace (Milestone 4).
// Run from server/: node --test integration/vendor-marketplace-replica.test.cjs
// No network: external TCP and fetch are blocked; Paystack and media storage are local fakes.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const net = require("node:net");
const http = require("node:http");

for (const key of Object.keys(process.env)) {
  if (!/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|HOME|NODE_TEST_CONTEXT)$/i.test(key)) delete process.env[key];
}
Object.assign(process.env, { NODE_ENV: "test", JWT_SECRET: crypto.randomBytes(32).toString("hex"), PUBLIC_SITE_URL: "https://vowlink.example", PAYSTACK_SECRET_KEY: "sk_test_synthetic_vendor", VENDOR_MARKETPLACE_ENABLED: "true" });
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
let replica, server, User, Profile, Program, Payment, Inquiry, Report;

// Fake Paystack: remembers initialized checkouts; tests choose the outcome.
const checkouts = new Map();
const tx = (reference, patch = {}) => { const c = checkouts.get(reference); return { id: 1, reference, status: "success", amount: c.amount, currency: "NGN", domain: "test",
  paid_at: new Date().toISOString(), customer: { email: c.email }, metadata: c.metadata, ...patch }; };
const verifyOverrides = new Map();
const fakePaystack = { configured: () => true, mode: () => "test", secret: () => process.env.PAYSTACK_SECRET_KEY,
  async initialize({ email, amount, reference, metadata, ...rest }) { checkouts.set(reference, { email, amount, metadata, rest }); return { authorizationUrl: `https://checkout.test/${reference}`, accessCode: "x" }; },
  async verify(reference) { return verifyOverrides.get(reference) || tx(reference); } };
const stored = new Map();
const fakeStorage = { async upload(dataUri) { const id = crypto.randomUUID(); stored.set(id, dataUri.length); return { url: `https://media.test/${id}.png`, storageId: id }; },
  async destroy(id) { stored.delete(id); } };
// Smallest valid PNG signature-checked upload (1x1).
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";

const session = (user) => jwt.sign({ id: user._id, email: user.email, role: user.role || "user" }, process.env.JWT_SECRET, { expiresIn: "1h" });
const as = (req, token) => req.set("Authorization", `Bearer ${token}`);
async function account(email, extra = {}) {
  const user = await User.create({ email, password: "synthetic-hash", displayName: "Synthetic organizer", accountMode: "events", ...extra });
  return { user, token: session(user) };
}
const complete = (revision, extra = {}) => ({ revision, businessName: "Lagos Lens Co.", tagline: "Candid event photography", description: "We photograph weddings, birthdays and launches across Lagos with a calm, documentary style.",
  categories: ["photography_video"], services: ["Photography", "Videography"], primaryCity: "Lagos", serviceAreas: ["Abuja"], priceFromNgn: 250000,
  contacts: { publicEmail: "hello@lagoslens.test", phone: "0803 123 4567", whatsapp: "+234 803 123 4567", website: "lagoslens.test" },
  socials: { instagram: "@lagoslens", facebook: "", tiktok: "", x: "" },
  packages: [{ name: "Half day", priceNgn: 250000, description: "Up to 6 hours", includes: ["150 edited photos"] }], verificationNote: "CAC number on request.", ...extra });

// Activates, fills in, uploads three photos and submits. Returns the profile.
async function submitted(token) {
  let me = (await as(request(server).post("/vendors/me/activate"), token).send({})).body.profile;
  me = (await as(request(server).put("/vendors/me/profile"), token).send(complete(me.revision))).body.profile;
  for (let i = 0; i < 3; i++) me = (await as(request(server).post("/vendors/me/images"), token).send({ kind: "portfolio", image: PNG })).body.profile;
  const response = await as(request(server).post("/vendors/me/submit"), token);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body.profile;
}
let adminToken;
const approve = (id) => as(request(server).post(`/vendor-admin/vendors/${id}/decision`), adminToken).send({ action: "approve" });

before(async () => {
  replica = await startLocalReplica({ database: "vowlink_vendor_integration" });
  await mongoose.connect(replica.uri, { serverSelectionTimeoutMS: 10000 });
  User = require("../models/User"); Profile = require("../models/VendorProfile"); Program = require("../models/VendorProgram");
  Payment = require("../models/VendorPayment"); Inquiry = require("../models/VendorInquiry"); Report = require("../models/VendorReport");
  await Promise.all([User.init(), Profile.init(), Program.init(), Payment.init(), Inquiry.init(), Report.init()]);
  require("../services/paystackClient").setPaystackAdapter(fakePaystack);
  require("../services/mediaStorage").setMediaStorage(fakeStorage);
  const admin = await User.create({ email: "reviewer@example.test", password: "x", displayName: "Reviewer", role: "admin", accountMode: "events", adminRoles: ["moderator"] });
  adminToken = session(admin);
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "8mb" }));
  const routes = require("../routes/vendorRoutes");
  app.use("/vendors", routes.own); app.use("/marketplace", routes.pub); app.use("/vendor-admin", routes.review);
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

test("A: an organizer turns on a vendor workspace on the same account; drafts save and stay private", async () => {
  const { user, token } = await account("organizer-a@example.test");
  assert.equal((await request(server).get("/vendors/me")).status, 401, "needs the normal account token");
  const before = await as(request(server).get("/vendors/me"), token);
  assert.equal(before.body.activated, false);
  const first = await as(request(server).post("/vendors/me/activate"), token).send({ businessName: "Lagos Lens" });
  const again = await as(request(server).post("/vendors/me/activate"), token).send({});
  assert.equal(first.body.profile.id, again.body.profile.id, "activation is idempotent");
  assert.equal(await Profile.countDocuments({ userId: user._id }), 1);
  // Partial drafts save without every field.
  const draft = await as(request(server).put("/vendors/me/profile"), token).send({ revision: first.body.profile.revision, businessName: "Lagos Lens Co.", categories: ["photography_video"] });
  assert.equal(draft.status, 200);
  assert.equal(draft.body.profile.status, "draft");
  // Stale revisions are refused.
  assert.equal((await as(request(server).put("/vendors/me/profile"), token).send({ revision: first.body.profile.revision, businessName: "X" })).status, 409);
  // Normalisation and validation.
  const saved = await as(request(server).put("/vendors/me/profile"), token).send(complete(draft.body.profile.revision));
  assert.equal(saved.body.profile.contacts.phone, "2348031234567");
  assert.equal(saved.body.profile.contacts.website, "https://lagoslens.test/");
  assert.equal(saved.body.profile.socials.instagram, "lagoslens");
  assert.equal((await as(request(server).put("/vendors/me/profile"), token).send(complete(saved.body.profile.revision, { categories: ["spaceships"] }))).status, 400);
  assert.equal((await as(request(server).put("/vendors/me/profile"), token).send(complete(saved.body.profile.revision, { contacts: { phone: "12" } }))).status, 400);
  // Not discoverable while a draft.
  const search = await request(server).get("/marketplace/vendors");
  assert.equal(search.body.vendors.some((v) => v.slug === saved.body.profile.slug), false);
  assert.equal((await request(server).get(`/marketplace/vendors/${saved.body.profile.slug}`)).status, 404);
  // Submitting an incomplete profile lists what is missing.
  const early = await as(request(server).post("/vendors/me/submit"), token);
  assert.equal(early.status, 400);
  assert.equal(early.body.code, "PROFILE_INCOMPLETE");
  assert.match(early.body.message, /portfolio/);
});

test("B: images go through media storage, are type-checked, limited and removed cleanly", async () => {
  const { token } = await account("organizer-b@example.test");
  await as(request(server).post("/vendors/me/activate"), token).send({});
  assert.equal((await as(request(server).post("/vendors/me/images"), token).send({ kind: "portfolio", image: "data:image/png;base64,AAAA" })).status, 400);
  assert.equal((await as(request(server).post("/vendors/me/images"), token).send({ kind: "banner", image: PNG })).status, 400);
  const logo = await as(request(server).post("/vendors/me/images"), token).send({ kind: "logo", image: PNG });
  const replaced = await as(request(server).post("/vendors/me/images"), token).send({ kind: "logo", image: PNG });
  assert.notEqual(logo.body.profile.logo.id, replaced.body.profile.logo.id);
  const oldId = logo.body.profile.logo.url.match(/test\/(.+)\.png/)[1];
  assert.equal(stored.has(oldId), false, "a replaced logo is deleted from storage");
  let profile;
  for (let i = 0; i < 12; i++) profile = (await as(request(server).post("/vendors/me/images"), token).send({ kind: "portfolio", image: PNG })).body.profile;
  assert.equal(profile.portfolio.length, 12);
  assert.equal((await as(request(server).post("/vendors/me/images"), token).send({ kind: "portfolio", image: PNG })).status, 409);
  const removed = await as(request(server).delete(`/vendors/me/images/${profile.portfolio[0].id}`), token);
  assert.equal(removed.body.profile.portfolio.length, 11);
});

test("C: review workflow: submit locks editing, changes requested, approval, Super Admin only", async () => {
  const { token } = await account("organizer-c@example.test");
  const profile = await submitted(token);
  assert.equal(profile.status, "pending_review");
  assert.equal((await as(request(server).put("/vendors/me/profile"), token).send(complete(profile.revision))).status, 409, "locked while in review");
  // A normal account cannot reach the review tools, even with role claims in its token.
  const forged = jwt.sign({ id: (await User.findOne({ email: "organizer-c@example.test" }))._id, role: "admin" }, process.env.JWT_SECRET);
  assert.equal((await as(request(server).get("/vendor-admin/vendors"), forged)).status, 403);
  assert.equal((await as(request(server).post(`/vendor-admin/vendors/${profile.id}/decision`), token).send({ action: "approve" })).status, 403);
  const queue = await as(request(server).get("/vendor-admin/vendors?status=pending_review"), adminToken);
  assert.ok(queue.body.vendors.some((v) => v.id === profile.id));
  assert.equal((await as(request(server).post(`/vendor-admin/vendors/${profile.id}/decision`), adminToken).send({ action: "request_changes" })).status, 400, "needs a note");
  await as(request(server).post(`/vendor-admin/vendors/${profile.id}/decision`), adminToken).send({ action: "request_changes", note: "Add a clearer cover photo." });
  let me = (await as(request(server).get("/vendors/me"), token)).body.profile;
  assert.equal(me.status, "changes_requested");
  assert.equal(me.review.note, "Add a clearer cover photo.");
  me = (await as(request(server).put("/vendors/me/profile"), token).send(complete(me.revision, { tagline: "Updated" }))).body.profile;
  assert.equal((await as(request(server).post("/vendors/me/submit"), token)).status, 200);
  const approved = await approve(profile.id);
  assert.equal(approved.status, 200);
  assert.equal(approved.body.vendor.status, "approved");
  // Approved but not listed until the vendor starts the trial or pays.
  me = (await as(request(server).get("/vendors/me"), token)).body.profile;
  assert.equal(me.listing.live, false);
  assert.equal(me.listing.state, "trial_available");
  assert.equal((await request(server).get(`/marketplace/vendors/${me.slug}`)).status, 404);
  // Verification checklist: all ticked marks verified.
  const detail = await as(request(server).get(`/vendor-admin/vendors/${profile.id}`), adminToken);
  const keys = detail.body.vendor.verification.checks.map((c) => c.key);
  const checked = await as(request(server).put(`/vendor-admin/vendors/${profile.id}/checks`), adminToken).send({ verified: keys });
  assert.equal(checked.body.vendor.verification.verified, true);
});

test("D: the free trial needs explicit consent, makes the vendor discoverable and never charges", async () => {
  const { token } = await account("organizer-d@example.test");
  const profile = await submitted(token);
  await approve(profile.id);
  assert.equal((await as(request(server).post("/vendors/me/listing/trial"), token).send({})).status, 400, "consent is required");
  const started = await as(request(server).post("/vendors/me/listing/trial"), token).send({ consent: true });
  assert.equal(started.status, 200);
  assert.equal(started.body.profile.listing.live, true);
  assert.equal(started.body.profile.listing.state, "trial");
  assert.equal(started.body.profile.listing.daysLeft, 30);
  assert.equal(await Payment.countDocuments({ profileId: profile.id }), 0, "no payment record or card is created");
  const early = await as(request(server).post("/vendors/me/listing/checkout"), token).send({});
  assert.equal(early.body.code, "ALREADY_PAID", "no paid period is sold while more than 5 trial days remain");
  const again = await as(request(server).post("/vendors/me/listing/trial"), token).send({ consent: true });
  assert.equal(String(again.body.profile.listing.trialEndsAt), String(started.body.profile.listing.trialEndsAt), "starting twice changes nothing");
  // Discoverable: search, filter and page.
  const found = await request(server).get("/marketplace/vendors?q=lens&category=photography_video&city=lagos");
  assert.ok(found.body.vendors.some((v) => v.slug === profile.slug));
  assert.equal((await request(server).get("/marketplace/vendors?category=catering")).body.vendors.some((v) => v.slug === profile.slug), false);
  const page = await request(server).get(`/marketplace/vendors/${profile.slug}`);
  assert.equal(page.status, 200);
  assert.equal(page.body.vendor.contacts.phone, "2348031234567");
  assert.equal(page.body.vendor.verification, undefined, "reviewer notes are never public");
  // Regex characters in search are treated literally.
  assert.equal((await request(server).get("/marketplace/vendors?q=.*")).status, 200);
  assert.equal((await request(server).get("/marketplace/vendors?q=.*")).body.total, 0);
  // Expiry hides the listing and keeps the profile.
  await Profile.updateOne({ _id: profile.id }, { $set: { "listing.trialEndsAt": new Date(Date.now() - 1000), "listing.visibleUntil": new Date(Date.now() - 1000) } });
  assert.equal((await request(server).get(`/marketplace/vendors/${profile.slug}`)).status, 404);
  const me = (await as(request(server).get("/vendors/me"), token)).body.profile;
  assert.equal(me.listing.state, "expired");
  assert.equal(me.portfolio.length, 3);
  assert.equal(me.businessName, "Lagos Lens Co.");
});

test("E: only the first 50 approved vendors get the trial slot, assigned once and atomically", async () => {
  await Program.updateOne({ key: "vendor_listing_trial_v1" }, { $set: { granted: 48 } }, { upsert: true });
  const vendors = [];
  for (let i = 0; i < 4; i++) { const { token } = await account(`slot-${i}@example.test`); vendors.push({ token, profile: await submitted(token) }); }
  await Promise.all(vendors.map((v) => approve(v.profile.id)));
  const states = await Promise.all(vendors.map(async (v) => (await as(request(server).get("/vendors/me"), v.token)).body.profile.listing));
  assert.equal(states.filter((s) => s.trialAvailable).length, 2);
  assert.equal((await Program.findOne({ key: "vendor_listing_trial_v1" })).granted, 50);
  const without = vendors[states.findIndex((s) => !s.trialAvailable)];
  const refused = await as(request(server).post("/vendors/me/listing/trial"), without.token).send({ consent: true });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, "TRIAL_UNAVAILABLE");
  // Re-approval after changes never takes a second slot.
  const withSlot = vendors[states.findIndex((s) => s.trialAvailable)];
  await as(request(server).post(`/vendor-admin/vendors/${withSlot.profile.id}/decision`), adminToken).send({ action: "request_changes", note: "Fix the cover." });
  await as(request(server).post("/vendors/me/submit"), withSlot.token);
  await approve(withSlot.profile.id);
  assert.equal((await Program.findOne({ key: "vendor_listing_trial_v1" })).granted, 50);
});

test("F: ₦3,000 buys one 30-day period, verified server-side, idempotent, never auto-renewed", async () => {
  const { user, token } = await account("payer@example.test");
  const profile = await submitted(token);
  assert.equal((await as(request(server).post("/vendors/me/listing/checkout"), token).send({})).status, 409, "approval first");
  await approve(profile.id);
  assert.equal((await as(request(server).post("/vendors/me/listing/checkout"), token).send({ amount: 100 })).status, 400, "the client cannot set the price");
  const checkout = await as(request(server).post("/vendors/me/listing/checkout"), token).send({});
  assert.equal(checkout.status, 200);
  assert.equal(checkout.body.amountNgn, 3000);
  const c = checkouts.get(checkout.body.reference);
  assert.equal(c.amount, 300000);
  assert.equal(c.rest.plan, undefined, "no Paystack subscription plan");
  // A tampered amount is rejected and does not list the vendor.
  verifyOverrides.set(checkout.body.reference, tx(checkout.body.reference, { amount: 100 }));
  const tampered = await as(request(server).get(`/vendors/me/listing/verify/${checkout.body.reference}`), token);
  assert.equal(tampered.body.payment.status, "rejected");
  assert.equal(tampered.body.profile.listing.live, false);
  // A genuine payment through verify and the webhook applies once.
  const second = await as(request(server).post("/vendors/me/listing/checkout"), token).send({});
  const listing = require("../services/vendorListing");
  const [viaVerify] = await Promise.all([as(request(server).get(`/vendors/me/listing/verify/${second.body.reference}`), token), listing.applyWebhook(tx(second.body.reference))]);
  assert.equal(viaVerify.status, 200);
  const me = (await as(request(server).get("/vendors/me"), token)).body.profile;
  assert.equal(me.listing.live, true);
  assert.equal(me.listing.daysLeft, 30, "one period only, even with verify and webhook racing");
  assert.equal(await Payment.countDocuments({ userId: user._id, status: "success" }), 1);
  // Another account cannot verify this reference.
  const other = await account("other-payer@example.test");
  assert.equal((await as(request(server).get(`/vendors/me/listing/verify/${second.body.reference}`), other.token)).status, 404);
  // Paying far ahead is refused.
  assert.equal((await as(request(server).post("/vendors/me/listing/checkout"), token).send({})).body.code, "ALREADY_PAID");
  // Hiding (cancelling) keeps everything and can be undone while time remains.
  const paused = await as(request(server).post("/vendors/me/listing/pause"), token);
  assert.equal(paused.body.profile.listing.live, false);
  assert.equal((await request(server).get(`/marketplace/vendors/${me.slug}`)).status, 404);
  assert.equal((await as(request(server).post("/vendors/me/listing/resume"), token)).body.profile.listing.live, true);
});

test("G: inquiries reach the vendor workspace only; reports and moderation hide a listing", async () => {
  await Program.updateOne({ key: "vendor_listing_trial_v1" }, { $set: { granted: 0 } }); // test E used up the 50 slots
  const { token } = await account("listed@example.test");
  const profile = await submitted(token);
  await approve(profile.id);
  await as(request(server).post("/vendors/me/listing/trial"), token).send({ consent: true });
  const organizer = await account("planner@example.test");
  const sent = await as(request(server).post(`/marketplace/vendors/${profile.slug}/inquiries`), organizer.token)
    .send({ name: "Bisi", email: "bisi@example.test", eventType: "Wedding", eventDate: "2031-05-02", guests: 200, packageName: "Half day", message: "Are you free on 2 May 2031?" });
  assert.equal(sent.status, 200);
  assert.equal((await request(server).post(`/marketplace/vendors/${profile.slug}/inquiries`).send({ name: "A", email: "bad", message: "Hello there friend" })).status, 400);
  assert.equal((await as(request(server).post(`/marketplace/vendors/${profile.slug}/inquiries`), token).send({ name: "Me", email: "me@example.test", message: "Testing my own page" })).status, 400, "not to yourself");
  const inbox = await as(request(server).get("/vendors/me/inquiries"), token);
  assert.equal(inbox.body.unread, 1);
  assert.equal(inbox.body.inquiries[0].packageName, "Half day");
  assert.equal(inbox.body.inquiries[0].guests, 200);
  assert.equal((await as(request(server).get("/vendors/me/inquiries"), organizer.token)).status, 404, "an organizer without a vendor workspace sees no inquiries");
  const read = await as(request(server).patch(`/vendors/me/inquiries/${inbox.body.inquiries[0].id}`), token).send({ status: "read" });
  assert.equal(read.body.inquiry.status, "read");
  assert.equal((await as(request(server).patch(`/vendors/me/inquiries/${inbox.body.inquiries[0].id}`), organizer.token).send({ status: "archived" })).status, 404);
  // Milestone 5 rule: anonymous serious reports never hide a listing on their own;
  // the case is escalated for a person to review.
  const r1 = await request(server).post(`/marketplace/vendors/${profile.slug}/reports`).set("X-Forwarded-For", "10.0.0.1").send({ reason: "scam_pricing", message: "Asked for a deposit to a personal account." });
  assert.equal(r1.status, 200);
  const dup = await request(server).post(`/marketplace/vendors/${profile.slug}/reports`).set("X-Forwarded-For", "10.0.0.1").send({ reason: "scam_pricing", message: "Asked again for a deposit." });
  assert.equal(dup.body.duplicate, true);
  assert.equal((await request(server).get(`/marketplace/vendors/${profile.slug}`)).status, 200);
  await request(server).post(`/marketplace/vendors/${profile.slug}/reports`).set("X-Forwarded-For", "10.0.0.2").send({ reason: "fake_listing", message: "These photos belong to another studio." });
  assert.equal((await request(server).get(`/marketplace/vendors/${profile.slug}`)).status, 200, "two anonymous reporters do not hide a listing");
  await as(request(server).post(`/vendor-admin/vendors/${profile.id}/decision`), adminToken).send({ action: "hold" });
  assert.equal((await request(server).get(`/marketplace/vendors/${profile.slug}`)).status, 404, "a reviewer can hide it while checking");
  const reports = await as(request(server).get("/vendor-admin/reports"), adminToken);
  assert.equal(reports.body.reports.filter((r) => r.vendor?.id === profile.id).length, 2);
  for (const r of reports.body.reports.filter((x) => x.vendor?.id === profile.id)) await as(request(server).patch(`/vendor-admin/reports/${r.id}`), adminToken).send({ status: "dismissed", note: "Checked with the vendor." });
  await as(request(server).post(`/vendor-admin/vendors/${profile.id}/decision`), adminToken).send({ action: "release_hold" });
  assert.equal((await request(server).get(`/marketplace/vendors/${profile.slug}`)).status, 200);
  // Suspension hides; reinstating restores; nothing is deleted.
  await as(request(server).post(`/vendor-admin/vendors/${profile.id}/decision`), adminToken).send({ action: "suspend", note: "Under investigation." });
  assert.equal((await request(server).get(`/marketplace/vendors/${profile.slug}`)).status, 404);
  const suspended = (await as(request(server).get("/vendors/me"), token)).body.profile;
  assert.equal(suspended.status, "suspended");
  assert.equal(suspended.review.note, "Under investigation.");
  assert.equal(suspended.portfolio.length, 3);
  assert.equal((await as(request(server).get("/vendors/me/inquiries"), token)).body.inquiries.length, 1);
  await as(request(server).post(`/vendor-admin/vendors/${profile.id}/decision`), adminToken).send({ action: "reinstate" });
  assert.equal((await request(server).get(`/marketplace/vendors/${profile.slug}`)).status, 200);
});

test("H: renaming an approved listing sends it back to review", async () => {
  await Program.updateOne({ key: "vendor_listing_trial_v1" }, { $set: { granted: 0 } }); // test E used up the 50 slots
  const { token } = await account("renamer@example.test");
  const profile = await submitted(token);
  await approve(profile.id);
  await as(request(server).post("/vendors/me/listing/trial"), token).send({ consent: true });
  let me = (await as(request(server).get("/vendors/me"), token)).body.profile;
  const minor = await as(request(server).put("/vendors/me/profile"), token).send(complete(me.revision, { tagline: "New tagline" }));
  assert.equal(minor.body.profile.status, "approved");
  const renamed = await as(request(server).put("/vendors/me/profile"), token).send(complete(minor.body.profile.revision, { businessName: "Totally Different Ltd" }));
  assert.equal(renamed.body.reReview, true);
  assert.equal(renamed.body.profile.status, "pending_review");
  assert.equal((await request(server).get(`/marketplace/vendors/${profile.slug}`)).status, 404);
  await approve(profile.id);
  me = (await as(request(server).get("/vendors/me"), token)).body.profile;
  assert.equal(me.listing.live, true, "the remaining trial time still applies after re-approval");
});

test("I: with the marketplace switch off, every vendor route answers 404 and nothing is created", async () => {
  const { token } = await account("switch-off@example.test");
  process.env.VENDOR_MARKETPLACE_ENABLED = "false";
  try {
    const own = await as(request(server).post("/vendors/me/activate"), token).send({ businessName: "Switch Off Studio" });
    const pub = await request(server).get("/marketplace/vendors");
    const review = await as(request(server).get("/vendor-admin/access"), adminToken);
    for (const response of [own, pub, review]) {
      assert.equal(response.status, 404);
      assert.equal(response.body.code, "VENDOR_MARKETPLACE_DISABLED");
    }
    assert.equal(await Profile.countDocuments({ businessName: "Switch Off Studio" }), 0);
  } finally { process.env.VENDOR_MARKETPLACE_ENABLED = "true"; }
});
