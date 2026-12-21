// Opt-in real MongoDB integration tests for Phase 4C event payments.
// Run from server/: node --test integration/event-payments-replica.test.cjs
// Paystack HTTP is replaced by an in-process adapter; nothing leaves the machine.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const net = require("node:net");
const http = require("node:http");

for (const key of Object.keys(process.env)) {
  if (!/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|HOME|NODE_TEST_CONTEXT)$/i.test(key)) delete process.env[key];
}
const SECRET = `sk_test_synthetic_${crypto.randomBytes(8).toString("hex")}`;
Object.assign(process.env, { NODE_ENV: "test", JWT_SECRET: crypto.randomBytes(32).toString("hex"), JWT_REFRESH_SECRET: crypto.randomBytes(32).toString("hex"),
  EVENT_WORKSPACE_INVITATIONS_ENABLED: "true", PAYSTACK_SECRET_KEY: SECRET, PUBLIC_SITE_URL: "http://localhost:5300" });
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
let replica, server, User, Workspace, Purchase, Entitlement, invitations;

// Synthetic Paystack: remembers initialized checkouts; tests decide outcomes.
const checkouts = new Map();
const outcomes = new Map();
const transactionFor = (reference, overrides = {}) => {
  const checkout = checkouts.get(reference);
  return { id: Math.floor(Math.random() * 1e9), reference, status: "success", amount: checkout.amount, currency: "NGN", domain: "test",
    paid_at: new Date().toISOString(), customer: { email: checkout.email }, metadata: { ...checkout.metadata }, gateway_response: "Approved", ...overrides };
};
const adapter = {
  configured: () => true, mode: () => "test", secret: () => SECRET,
  async initialize({ email, amount, reference, metadata, callbackUrl }) {
    checkouts.set(reference, { email, amount, metadata, callbackUrl });
    return { authorizationUrl: `https://checkout.paystack.com/synthetic${checkouts.size}`, accessCode: `ac_${checkouts.size}` };
  },
  async verify(reference) {
    const outcome = outcomes.get(reference);
    return typeof outcome === "function" ? outcome() : transactionFor(reference, outcome || { status: "ongoing" });
  },
};
const session = (user) => jwt.sign({ id: user._id, email: user.email, role: "user", accountMode: "events" }, process.env.JWT_SECRET, { expiresIn: "1h" });
const as = (req, token) => req.set("Authorization", `Bearer ${token}`);
async function owner(email) {
  const user = await User.create({ email, password: "synthetic-hash", displayName: "Synthetic owner", accountMode: "events" });
  return { user, token: session(user) };
}
const readyEvent = (user, type) => Workspace.create({ ownerUserId: user._id, type, setupState: "ready",
  shared: { title: `Paid ${type}`, eventDate: "2031-07-02", timezone: "Africa/Lagos", locationState: "to_be_announced" },
  [type]: type === "wedding" ? { partner1Name: "Ada", partner2Name: "Tobi" } : { honoreeName: "Robin", organizerName: "Pat" },
  invitationSettings: { template: "minimalist", accent: "#96702e", message: "Celebrate with us.", published: false } });
const checkout = (token, event, tier) => as(request(server).post(`/events/${event._id}/payments`), token).send({ tier });
const verify = (token, event, reference) => as(request(server).post(`/events/${event._id}/payments/${reference}/verify`), token).send({});
function webhook(data, signatureOverride) {
  const body = { event: "charge.success", data };
  const signature = signatureOverride || crypto.createHmac("sha512", SECRET).update(JSON.stringify(body)).digest("hex");
  return request(server).post("/auth/paystack/webhook").set("x-paystack-signature", signature).send(body);
}
const publish = async (token, event) => {
  const current = await Workspace.findById(event._id);
  return as(request(server).put(`/events/${event._id}/invitation`), token).send({ revision: current.__v, template: "minimalist", accent: "#96702e", message: "Celebrate with us.", published: true, rsvpDeadline: null });
};
const addGuests = (user, event, count, prefix = "Guest") => Promise.all(Array.from({ length: count }, (_, index) =>
  invitations.createGuest(String(user._id), String(event._id), crypto.randomUUID(), { guestName: `${prefix} ${index + 1}`, allowedGuests: 1, category: "Guest" })));

before(async () => {
  replica = await startLocalReplica({ database: "vowlink_event_payments_integration" });
  await mongoose.connect(replica.uri, { serverSelectionTimeoutMS: 10000 });
  User = require("../models/User"); Workspace = require("../models/EventWorkspace");
  Purchase = require("../models/EventPurchase"); Entitlement = require("../models/EventEntitlement");
  invitations = require("../services/workspaceInvitations");
  await Promise.all([User.init(), Workspace.init(), Purchase.init(), Entitlement.init(), require("../models/WorkspaceInvitation").init(), require("../models/RSVP").init()]);
  require("../services/paystackClient").setPaystackAdapter(adapter);
  const app = express(); app.use(express.json());
  app.use("/events", require("../routes/eventRoutes"));
  app.use("/public-events", require("../routes/publicEventRoutes"));
  app.use(require("../middleware/legacyEventBoundary").legacyEventBoundary);
  app.use("/auth", require("../routes/authRoutes"));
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

test("plan prices are server-authoritative and match legacy checkout: ₦1,500 / ₦2,000 / ₦5,000", async () => {
  const { token } = await owner("prices@example.test");
  const plans = (await as(request(server).get("/events/plans"), token)).body;
  assert.deepEqual(plans.plans.map(({ tier, priceNgn, guests }) => [tier, priceNgn, guests]), [["free", 1500, 20], ["plus", 2000, 100], ["pro", 5000, 500]]);
  const legacy = (await request(server).get("/auth/pricing")).body;
  assert.deepEqual(legacy.prices, { free: 1500, plus: 2000, pro: 5000 }); assert.equal(legacy.version, plans.pricingVersion);
});

for (const type of ["wedding", "birthday"]) for (const [tier, amount] of [["free", 150000], ["plus", 200000], ["pro", 500000]]) {
  test(`${type} ${tier}: unpaid cannot publish; verified checkout activates exactly this event`, async () => {
    const { user, token } = await owner(`${type}-${tier}@example.test`);
    const event = await readyEvent(user, type), sibling = await readyEvent(user, type);
    assert.equal((await publish(token, event)).status, 402);
    assert.equal((await checkout(token, event, "gold")).status, 400);
    assert.equal((await as(request(server).post(`/events/${event._id}/payments`), token).send({ tier, amount: 1 })).status, 400, "client cannot set the amount");
    const started = await checkout(token, event, tier);
    assert.equal(started.status, 201, JSON.stringify(started.body));
    const sent = checkouts.get(started.body.reference);
    assert.equal(sent.amount, amount); assert.equal(sent.metadata.workspaceId, String(event._id)); assert.equal(sent.metadata.tier, tier);
    assert.equal(sent.metadata.paymentType, "event_activation"); assert.match(sent.metadata.pricingVersion, /pro-5000/);
    assert.equal(sent.callbackUrl, `http://localhost:5300/events/${event._id}/plan`);
    outcomes.set(started.body.reference, {});
    const verified = await verify(token, event, started.body.reference);
    assert.equal(verified.status, 200, JSON.stringify(verified.body));
    assert.equal(verified.body.purchase.status, "success"); assert.equal(verified.body.plan.tier, tier);
    assert.equal((await Entitlement.findOne({ workspaceId: event._id })).tier, tier);
    assert.equal(await Entitlement.countDocuments({ workspaceId: sibling._id }), 0, "the sibling event stays unpaid");
    const published = await publish(token, event);
    assert.equal(published.status, 200, JSON.stringify(published.body));
    assert.equal((await publish(token, sibling)).status, 402);
    assert.equal((await checkout(token, event, tier)).status, 409, "no second activation or upgrade path");
    const features = (await as(request(server).get(`/events/${event._id}/dashboard`), token)).body.features;
    assert.equal(features.gallery.available, true); // every plan has a gallery since December 2026 (Classic 3 photos) assert.equal(features.checkIn.available, tier !== "free");
    assert.equal(features.seating.available, tier === "pro"); assert.equal(features.staffCheckIn.available, tier === "pro");
    assert.equal(features.whatsappCloud.available, tier === "pro", "One-Send is Pro only"); assert.equal(features.giftPayments.available, false);
    // Legacy account tier and balances are untouched by event purchases.
    const account = await User.findById(user._id);
    assert.equal(account.tier, "unpaid"); assert.equal(account.whatsappCloudExtraSends, 0);
  });
}

test("delayed payment stays pending, then duplicate webhooks and verify activate once", async () => {
  const { user, token } = await owner("delayed@example.test");
  const event = await readyEvent(user, "wedding");
  const { reference } = (await checkout(token, event, "plus")).body;
  outcomes.set(reference, { status: "ongoing" });
  let result = await verify(token, event, reference);
  assert.equal(result.body.purchase.status, "pending"); assert.equal(result.body.plan, null);
  const data = transactionFor(reference);
  outcomes.set(reference, {});
  const deliveries = await Promise.all([webhook(data), webhook(data), webhook(data), verify(token, event, reference)]);
  assert.ok(deliveries.every((response) => response.status === 200), JSON.stringify(deliveries.map((r) => r.body)));
  assert.equal(await Entitlement.countDocuments({ workspaceId: event._id }), 1);
  const purchase = await Purchase.findOne({ reference });
  assert.equal(purchase.status, "success"); assert.ok(["webhook", "verify"].includes(purchase.activatedVia));
  assert.equal((await webhook(data)).status, 200, "late retry is harmless");
  result = await verify(token, event, reference);
  assert.equal(result.body.purchase.status, "success"); assert.equal(result.body.plan.tier, "plus");
});

test("failed, wrong-amount, wrong-currency, tampered and unsigned payments never activate", async () => {
  const { user, token } = await owner("bad-payments@example.test");
  const event = await readyEvent(user, "birthday");
  const cases = [
    [{ status: "failed", gateway_response: "Declined" }, "failed"],
    [{ amount: 100 }, "rejected"],
    [{ currency: "USD" }, "rejected"],
    [{ domain: "live" }, "rejected"],
    [{ customer: { email: "someone-else@example.test" } }, "rejected"],
  ];
  for (const [override, status] of cases) {
    const { reference } = (await checkout(token, event, "pro")).body;
    outcomes.set(reference, override);
    const result = await verify(token, event, reference);
    assert.equal(result.body.purchase.status, status, JSON.stringify(override));
  }
  // Metadata tampering: a lower tier or forged price signature is rejected.
  const tampered = (await checkout(token, event, "pro")).body.reference;
  outcomes.set(tampered, { metadata: { ...checkouts.get(tampered).metadata, priceSignature: "0".repeat(64) } });
  assert.equal((await verify(token, event, tampered)).body.purchase.status, "rejected");
  // Unsigned/forged webhook is refused before any processing.
  const forged = (await checkout(token, event, "pro")).body.reference;
  assert.equal((await webhook(transactionFor(forged), "f".repeat(128))).status, 401);
  assert.equal((await Purchase.findOne({ reference: forged })).status, "initialized");
  assert.equal(await Entitlement.countDocuments({ workspaceId: event._id }), 0);
  assert.equal((await publish(token, event)).status, 402);
  // After failures the owner can still buy normally.
  outcomes.set(forged, {});
  assert.equal((await verify(token, event, forged)).body.plan.tier, "pro");
});

// Real Paystack behaviour (seen in test mode, 21 Dec 2026): a declined card can be retried on the
// same checkout, so one reference can be "failed" first and "success" later.
test("a declined card retried on the same checkout activates once, by webhook or by checking again", async () => {
  const { user, token } = await owner("retry-card@example.test");
  for (const via of ["webhook", "verify"]) {
    const event = await readyEvent(user, "birthday");
    const { reference } = (await checkout(token, event, "plus")).body;
    outcomes.set(reference, { status: "failed", gateway_response: "Declined" });
    assert.equal((await verify(token, event, reference)).body.purchase.status, "failed");
    assert.equal(await Entitlement.countDocuments({ workspaceId: event._id }), 0);
    outcomes.set(reference, {});
    if (via === "webhook") assert.equal((await webhook(transactionFor(reference))).status, 200);
    const again = await verify(token, event, reference);
    assert.equal(again.body.purchase.status, "success"); assert.equal(again.body.plan.tier, "plus");
    assert.equal((await webhook(transactionFor(reference))).status, 200);
    assert.equal(await Entitlement.countDocuments({ workspaceId: event._id }), 1);
    const saved = await Purchase.findOne({ reference });
    assert.equal(saved.failureReason, ""); assert.equal(saved.activatedVia, via);
  }
});

test("customer-paid Paystack fees activate exactly once; underpaid, unexplained or manipulated amounts never do", async () => {
  const { user, token } = await owner("fees@example.test");
  // Business pays the fee: Paystack reports requested_amount equal to amount.
  const merchant = await readyEvent(user, "wedding");
  const merchantRef = (await checkout(token, merchant, "free")).body.reference;
  outcomes.set(merchantRef, { requested_amount: 150000, fees: 2250 });
  assert.equal((await verify(token, merchant, merchantRef)).body.purchase.status, "success");
  assert.equal((await Purchase.findOne({ reference: merchantRef })).customerFeeKobo, 0);

  // Customer pays the fee: the real Paystack test-mode numbers for Classic.
  const event = await readyEvent(user, "wedding");
  const reference = (await checkout(token, event, "free")).body.reference;
  assert.equal(checkouts.get(reference).amount, 150000, "checkout is created at the server price");
  const paid = transactionFor(reference, { amount: 152285, requested_amount: 150000, fees: 2285 });
  outcomes.set(reference, paid);
  const deliveries = await Promise.all([webhook(paid), webhook(paid), verify(token, event, reference), verify(token, event, reference)]);
  assert.ok(deliveries.every((response) => response.status === 200), JSON.stringify(deliveries.map((r) => r.body)));
  assert.equal(await Entitlement.countDocuments({ workspaceId: event._id }), 1);
  const purchase = await Purchase.findOne({ reference });
  assert.equal(purchase.status, "success"); assert.equal(purchase.amountKobo, 150000);
  assert.equal(purchase.paidAmountKobo, 152285); assert.equal(purchase.customerFeeKobo, 2285);
  assert.equal((await webhook(paid)).status, 200); assert.equal((await verify(token, event, reference)).body.plan.tier, "free");
  assert.equal(await Entitlement.countDocuments({ workspaceId: event._id }), 1, "retries never add a second entitlement");

  // A webhook that omits fee details is confirmed through Paystack's verify API first.
  const late = await readyEvent(user, "birthday");
  const lateRef = (await checkout(token, late, "plus")).body.reference;
  outcomes.set(lateRef, { amount: 203045, requested_amount: 200000, fees: 3045 });
  assert.equal((await webhook(transactionFor(lateRef, { amount: 203045 }))).status, 200);
  assert.equal((await Purchase.findOne({ reference: lateRef })).status, "success");
  assert.equal(await Entitlement.countDocuments({ workspaceId: late._id }), 1);

  const bad = await readyEvent(user, "birthday");
  const cases = [
    { amount: 149000, requested_amount: 150000, fees: 0 },        // underpaid
    { amount: 148000, requested_amount: 148000, fees: 2200 },     // underpaid, business-paid fee
    { amount: 152285, requested_amount: 149000, fees: 3285 },     // manipulated requested amount
    { amount: 160000, requested_amount: 150000, fees: 2285 },     // excess not explained by the fee
    { amount: 200000, requested_amount: 150000, fees: 50000 },    // "fee" larger than any Paystack fee
    { amount: 152285, requested_amount: "150000", fees: 2285 },   // malformed
    { amount: 152285, requested_amount: 150000 },                 // fee missing
    { amount: 152285 },                                           // fee details missing on verify
    { amount: 152285, requested_amount: 150000, fees: 2285, currency: "USD" },
    { amount: 152285, requested_amount: 150000, fees: 2285, status: "failed" },
  ];
  for (const override of cases) {
    const ref = (await checkout(token, bad, "free")).body.reference;
    outcomes.set(ref, override);
    const status = (await verify(token, bad, ref)).body.purchase.status;
    assert.ok(["rejected", "failed"].includes(status), `${JSON.stringify(override)} -> ${status}`);
  }
  // A webhook without fee details, where verify also lacks them, is rejected.
  const bare = (await checkout(token, bad, "free")).body.reference;
  outcomes.set(bare, { amount: 152285 });
  assert.equal((await webhook(transactionFor(bare, { amount: 152285 }))).status, 200);
  assert.equal((await Purchase.findOne({ reference: bare })).status, "rejected");
  assert.equal(await Entitlement.countDocuments({ workspaceId: bad._id }), 0);
});

test("payments cannot be moved between events or accounts, and a second paid checkout is held for review", async () => {
  const a = await owner("cross-a@example.test"), b = await owner("cross-b@example.test");
  const eventA = await readyEvent(a.user, "wedding"), eventA2 = await readyEvent(a.user, "birthday"), eventB = await readyEvent(b.user, "wedding");
  const { reference } = (await checkout(a.token, eventA, "plus")).body;
  outcomes.set(reference, {});
  assert.equal((await verify(a.token, eventA2, reference)).status, 404, "same owner, other event");
  assert.equal((await verify(b.token, eventB, reference)).status, 404, "other account");
  assert.equal((await verify(b.token, eventA, reference)).status, 404, "other account on the right event");
  // A webhook whose metadata points at a different event is rejected.
  await webhook(transactionFor(reference, { metadata: { ...checkouts.get(reference).metadata, workspaceId: String(eventA2._id) } }));
  assert.equal((await Purchase.findOne({ reference })).status, "rejected");
  assert.equal(await Entitlement.countDocuments({ workspaceId: { $in: [eventA._id, eventA2._id] } }), 0);
  // Two checkouts opened for one event and both paid: the first activates, the second is held.
  const first = (await checkout(a.token, eventA, "plus")).body.reference;
  const second = (await checkout(a.token, eventA, "pro")).body.reference;
  outcomes.set(first, {}); outcomes.set(second, {});
  await Promise.all([webhook(transactionFor(first)), webhook(transactionFor(second))]);
  const statuses = (await Purchase.find({ reference: { $in: [first, second] } })).map((p) => p.status).sort();
  assert.deepEqual(statuses, ["duplicate", "success"]);
  assert.equal(await Entitlement.countDocuments({ workspaceId: eventA._id }), 1);
});

test("guest limits hold under concurrency, block oversized publishing and never block RSVP edits", async () => {
  const { user, token } = await owner("limits@example.test");
  const event = await readyEvent(user, "birthday");
  await addGuests(user, event, 18);
  const { reference } = (await checkout(token, event, "free")).body;
  outcomes.set(reference, {});
  assert.equal((await verify(token, event, reference)).body.plan.tier, "free");
  const create = (name) => as(request(server).post(`/events/${event._id}/guests`), token).set("Idempotency-Key", crypto.randomUUID()).send({ guestName: name, allowedGuests: 1, category: "Guest" });
  const results = await Promise.all(Array.from({ length: 6 }, (_, index) => create(`Racer ${index}`)));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 201, 409, 409, 409, 409]);
  assert.equal(results.find((r) => r.status === 409).body.code, "GUEST_LIMIT_REACHED");
  assert.equal(await require("../models/WorkspaceInvitation").countDocuments({ workspaceId: event._id, revokedAt: null }), 20);
  assert.equal((await publish(token, event)).status, 200);
  // RSVP: every invited guest can answer, and existing answers can change at the limit.
  const guests = (await require("../models/WorkspaceInvitation").find({ workspaceId: event._id, revokedAt: null }));
  for (const guest of guests) await invitations.respond(guest.slug, { guestName: guest.guestName, phone: "07000000001", attending: "Yes", numberOfGuests: 1 });
  const edited = await invitations.respond(guests[0].slug, { guestName: guests[0].guestName, phone: "07000000001", attending: "No", numberOfGuests: 0 });
  assert.equal(edited.attending, "No");
  // An unpaid event over the Classic size cannot buy Classic.
  const big = await readyEvent(user, "wedding");
  await addGuests(user, big, 21, "Big");
  const tooSmall = await checkout(token, big, "free");
  assert.equal(tooSmall.status, 409); assert.equal(tooSmall.body.code, "PLAN_TOO_SMALL");
  assert.equal((await checkout(token, big, "plus")).status, 201);
});

test("the activated amount is the one signed at checkout; legacy upgrades still use the account flow", async () => {
  const { user, token } = await owner("price-change@example.test");
  const event = await readyEvent(user, "wedding");
  const { reference } = (await checkout(token, event, "pro")).body;
  // Simulate an older pricing version for this in-flight checkout by recording what was signed at that time.
  const purchase = await Purchase.findOne({ reference });
  assert.equal(purchase.amountKobo, 500000);
  outcomes.set(reference, {});
  assert.equal((await verify(token, event, reference)).body.plan.tier, "pro");
  // A legacy couple_upgrade webhook for a legacy wedding account still upgrades that account only.
  const legacy = await User.create({ email: "legacy-buyer@example.test", password: "x", partner1Name: "Legacy", partner2Name: "Pair", tier: "unpaid" });
  const { quoteSignature, PRICING_VERSION } = require("../utils/planPricing");
  const legacyReference = `vowlink-plan-${crypto.randomUUID()}`;
  const legacyData = { reference: legacyReference, status: "success", amount: 200000, currency: "NGN", domain: "test", customer: { email: legacy.email },
    metadata: { paymentType: "couple_upgrade", tier: "plus", userId: String(legacy._id), pricingVersion: PRICING_VERSION,
      priceSignature: quoteSignature(SECRET, { tier: "plus", userId: legacy._id, email: legacy.email, reference: legacyReference, amount: 200000 }) } };
  assert.equal((await webhook(legacyData)).status, 200);
  assert.equal((await User.findById(legacy._id)).tier, "plus");
  assert.equal(await Entitlement.countDocuments({ userId: legacy._id }), 0);
});

// ---- Commercial policies: people-based limits, upgrades, duplicates and refunds ----
const Invitation = () => require("../models/WorkspaceInvitation");
const party = (user, event, sizes, prefix = "Party") => Promise.all(sizes.map((allowedGuests, index) =>
  invitations.createGuest(String(user._id), String(event._id), crypto.randomUUID(), { guestName: `${prefix} ${index + 1}`, allowedGuests, category: "Family" })));
const resize = async (user, event, guestId, allowedGuests) => {
  const guest = await Invitation().findById(guestId);
  return invitations.editGuest(String(user._id), String(event._id), String(guestId), { revision: guest.__v || 0, guestName: guest.guestName, allowedGuests, category: guest.category });
};
const activate = async (token, event, tier) => {
  const { reference } = (await checkout(token, event, tier)).body;
  outcomes.set(reference, {});
  assert.equal((await verify(token, event, reference)).body.plan.tier, tier);
  return reference;
};
const overview = async (token, event) => (await as(request(server).get(`/events/${event._id}/plan`), token)).body;

test("guest limits count invited people, including party sizes, across active invitations", async () => {
  const { user, token } = await owner("people@example.test");
  const event = await readyEvent(user, "wedding");
  await activate(token, event, "free");
  const [a, b, c] = await party(user, event, [10, 4, 4]);
  assert.equal((await overview(token, event)).usage.guests, 18);
  assert.equal((await overview(token, event)).usage.invitations, 3);
  // Three more people do not fit Classic's 20, even as one invitation.
  const add = await as(request(server).post(`/events/${event._id}/guests`), token).set("Idempotency-Key", crypto.randomUUID())
    .send({ guestName: "Too many", allowedGuests: 3, category: "Guest" });
  assert.equal(add.status, 409); assert.equal(add.body.code, "GUEST_LIMIT_REACHED");
  // Concurrent party-size increases: only one of two +2 edits fits.
  const results = await Promise.allSettled([resize(user, event, b.id, 6), resize(user, event, c.id, 6)]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(results.find((r) => r.status === "rejected").reason.code, "GUEST_LIMIT_REACHED");
  assert.equal((await overview(token, event)).usage.guests, 20);
  // Reducing a party, or revoking an invitation, frees places.
  await resize(user, event, a.id, 8);
  assert.equal((await overview(token, event)).usage.guests, 18);
  const revoked = await Invitation().findById(a.id);
  await invitations.editGuest(String(user._id), String(event._id), String(a.id), { revision: revoked.__v || 0 }, true);
  await party(user, event, [10], "After revoke");
  assert.equal((await overview(token, event)).usage.guests, 20);
  // Unpaid: Classic is too small for 21 people across 3 invitations.
  const unpaid = await readyEvent(user, "birthday");
  await party(user, unpaid, [10, 10, 1]);
  const small = await checkout(token, unpaid, "free");
  assert.equal(small.status, 409); assert.equal(small.body.code, "PLAN_TOO_SMALL");
});

test("an event over its limit keeps its data but cannot publish until it is upgraded", async () => {
  const { user, token } = await owner("over-limit@example.test");
  const event = await readyEvent(user, "wedding");
  await party(user, event, [10, 10, 5]); // 25 people while unpaid (preparation allows more)
  // Simulate an event activated under the old invitation-count rule.
  const reference = (await checkout(token, event, "plus")).body.reference;
  outcomes.set(reference, {}); await verify(token, event, reference);
  await Entitlement.updateOne({ workspaceId: event._id }, { $set: { tier: "free" } });
  const blocked = await publish(token, event);
  assert.equal(blocked.status, 409, JSON.stringify(blocked.body));
  assert.equal(await Invitation().countDocuments({ workspaceId: event._id, revokedAt: null }), 3, "nothing is deleted");
});

test("upgrades charge the current price difference, keep event data and apply exactly once", async () => {
  const { user, token } = await owner("upgrade@example.test");
  const event = await readyEvent(user, "wedding");
  await activate(token, event, "free");
  await party(user, event, [2, 3]);
  assert.equal((await publish(token, event)).status, 200);
  const before = await overview(token, event);
  assert.deepEqual(before.upgrades.map(({ tier, priceNgn, amountKobo }) => [tier, priceNgn, amountKobo]), [["plus", 500, 50000], ["pro", 3500, 350000]]);
  assert.equal(before.upgradeNeedsSupport, false);
  // Same tier and downgrades are refused.
  assert.equal((await checkout(token, event, "free")).body.code, "PLAN_ACTIVE");
  const started = await checkout(token, event, "plus");
  assert.equal(started.status, 201, JSON.stringify(started.body));
  const sent = checkouts.get(started.body.reference);
  assert.equal(sent.amount, 50000); assert.equal(sent.metadata.kind, "upgrade"); assert.equal(sent.metadata.fromTier, "free");
  // Customer-paid fee on the ₦500 difference, delivered by verify and webhooks at once.
  const paid = transactionFor(started.body.reference, { amount: 50750, requested_amount: 50000, fees: 750 });
  outcomes.set(started.body.reference, paid);
  const deliveries = await Promise.all([webhook(paid), webhook(paid), verify(token, event, started.body.reference)]);
  assert.ok(deliveries.every((r) => r.status === 200), JSON.stringify(deliveries.map((r) => r.body)));
  const entitlement = await Entitlement.findOne({ workspaceId: event._id });
  assert.equal(entitlement.tier, "plus"); assert.equal(entitlement.upgrades.length, 1);
  assert.equal(entitlement.upgrades[0].reference, started.body.reference);
  assert.equal(await Entitlement.countDocuments({ workspaceId: event._id }), 1);
  assert.equal((await Purchase.findOne({ reference: started.body.reference })).customerFeeKobo, 750);
  const after = await overview(token, event);
  assert.equal(after.plan.tier, "plus"); assert.equal(after.usage.guests, 5); assert.equal(after.published, true, "data and publication are kept");
  assert.deepEqual(after.upgrades.map(({ tier, priceNgn }) => [tier, priceNgn]), [["pro", 3000]]);
  assert.equal(after.purchases[0].label, "Upgrade to Plus");
  assert.equal((await checkout(token, event, "free")).body.code, "PLAN_ACTIVE", "no downgrade");
  assert.equal((await checkout(token, event, "plus")).body.code, "PLAN_ACTIVE");
  // Plus -> Pro is ₦3,000; a tampered fromTier is rejected.
  const pro = (await checkout(token, event, "pro")).body.reference;
  assert.equal(checkouts.get(pro).amount, 300000);
  outcomes.set(pro, { metadata: { ...checkouts.get(pro).metadata, fromTier: "free" } });
  assert.equal((await verify(token, event, pro)).body.purchase.status, "rejected");
  assert.equal((await Entitlement.findOne({ workspaceId: event._id })).tier, "plus");
  const pro2 = (await checkout(token, event, "pro")).body.reference;
  outcomes.set(pro2, {});
  assert.equal((await verify(token, event, pro2)).body.plan.tier, "pro");
  assert.equal((await overview(token, event)).upgrades.length, 0);
});

test("two upgrades paid for the same plan state apply once; the other is held for review", async () => {
  const { user, token } = await owner("upgrade-race@example.test");
  const event = await readyEvent(user, "birthday");
  await activate(token, event, "free");
  const toPlus = (await checkout(token, event, "plus")).body.reference;
  const toPro = (await checkout(token, event, "pro")).body.reference;
  outcomes.set(toPlus, {}); outcomes.set(toPro, {});
  await Promise.all([webhook(transactionFor(toPlus)), webhook(transactionFor(toPro))]);
  const purchases = await Purchase.find({ reference: { $in: [toPlus, toPro] } });
  assert.deepEqual(purchases.map((p) => p.status).sort(), ["duplicate", "success"]);
  const held = purchases.find((p) => p.status === "duplicate");
  assert.equal(held.review.state, "open"); assert.equal(held.review.entries[0].action, "flagged");
  const entitlement = await Entitlement.findOne({ workspaceId: event._id });
  assert.equal(entitlement.upgrades.length, 1);
  assert.equal(entitlement.tier, purchases.find((p) => p.status === "success").tier);
});

test("plans bought at earlier prices are sent to support instead of upgrading", async () => {
  const { user, token } = await owner("historical@example.test");
  const event = await readyEvent(user, "wedding");
  await activate(token, event, "free");
  await Entitlement.collection.updateOne({ workspaceId: event._id }, { $set: { pricingVersion: "2026-11-23-free-1500-plus-2000-pro-3000" } }); // pricingVersion is immutable through the model
  const view = await overview(token, event);
  assert.deepEqual(view.upgrades, []); assert.equal(view.upgradeNeedsSupport, true);
  const refused = await checkout(token, event, "pro");
  assert.equal(refused.status, 409); assert.equal(refused.body.code, "UPGRADE_NEEDS_SUPPORT");
});

test("admins reconcile flagged payments and record refunds; nothing calls Paystack", async () => {
  const reviews = require("../services/eventPaymentReviews");
  const admin = await User.create({ email: "payments-admin-qa@example.test", password: "synthetic-hash", role: "admin", adminRoles: ["finance"], partner1Name: "Admin", partner2Name: "Synthetic" });
  const adminToken = jwt.sign({ id: admin._id, email: admin.email, role: "admin" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  const app = express(); app.use(express.json()); app.use("/super-admin", require("../routes/superAdminRoutes"));
  const { user, token } = await owner("refunds@example.test");
  // A non-admin is refused.
  assert.equal((await as(request(app).get("/super-admin/event-payments/review"), token)).status, 403);

  // Duplicate charge: flagged automatically, refund approved then recorded.
  const event = await readyEvent(user, "wedding");
  const first = (await checkout(token, event, "plus")).body.reference;
  const second = (await checkout(token, event, "plus")).body.reference;
  outcomes.set(first, {}); outcomes.set(second, {});
  await verify(token, event, first); await verify(token, event, second);
  const listed = (await as(request(app).get("/super-admin/event-payments/review?state=open"), adminToken)).body.payments;
  const duplicate = listed.find((p) => p.reference === second);
  assert.equal(duplicate.status, "duplicate"); assert.equal(duplicate.refund.basis, "duplicate_charge");
  const act = (reference, body) => as(request(app).post(`/super-admin/event-payments/${reference}/review`), adminToken).send(body);
  assert.equal((await act(second, { action: "record_refund", refundReference: "RFD_1" })).status, 409, "approval comes first");
  assert.equal((await act(second, { action: "approve_refund" })).status, 400, "a decision needs a note");
  assert.equal((await act(second, { action: "approve_refund", note: "Same card charged twice, confirmed in Paystack." })).status, 200);
  assert.equal((await act(second, { action: "record_refund" })).status, 400, "the Paystack refund reference is required");
  const recorded = await act(second, { action: "record_refund", refundReference: "RFD_synthetic_1" });
  assert.equal(recorded.status, 200, JSON.stringify(recorded.body));
  assert.equal(recorded.body.payment.status, "refunded"); assert.equal(recorded.body.payment.review.state, "refunded");
  assert.deepEqual(recorded.body.payment.review.entries.map((e) => e.action), ["flagged", "approve_refund", "record_refund"]);
  assert.equal((await Entitlement.findOne({ workspaceId: event._id })).tier, "plus", "the original payment's plan stays");

  // Refund request within 7 days on an unpublished event: the plan is removed when the refund is recorded.
  const request7 = await act(first, { action: "open", note: "Customer asked for a refund on day 2." });
  assert.equal(request7.status, 200, JSON.stringify(request7.body));
  assert.equal(request7.body.payment.refund.basis, "within_7_days_unpublished");
  await act(first, { action: "approve_refund", note: "Within policy." });
  assert.equal((await act(first, { action: "record_refund", refundReference: "RFD_synthetic_2" })).status, 200);
  assert.equal(await Entitlement.countDocuments({ workspaceId: event._id }), 0);
  assert.equal((await publish(token, event)).status, 402, "a refunded event is unpaid again");

  // Published, or older than 7 days: outside the standard policy (advisory only).
  const published = await readyEvent(user, "birthday");
  const paidRef = await activate(token, published, "free");
  assert.equal((await publish(token, published)).status, 200);
  assert.ok((await Workspace.findById(published._id)).firstPublishedAt);
  assert.equal((await act(paidRef, { action: "open", note: "Asked after publishing." })).body.payment.refund.basis, "published");
  assert.equal((await act(paidRef, { action: "approve_refund", note: "Service failure." })).status, 200);
  const stillLive = await act(paidRef, { action: "record_refund", refundReference: "RFD_synthetic_3" });
  assert.equal(stillLive.status, 409); assert.equal(stillLive.body.code, "EVENT_PUBLISHED");
  assert.equal((await act(paidRef, { action: "close_no_refund", note: "Resolved without refund." })).body.payment.review.state, "closed_no_refund");
  assert.equal(await Entitlement.countDocuments({ workspaceId: published._id }), 1);

  const old = await readyEvent(user, "birthday");
  const oldRef = await activate(token, old, "free");
  await Purchase.updateOne({ reference: oldRef }, { $set: { paidAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) } });
  const oldPurchase = await Purchase.findOne({ reference: oldRef });
  assert.equal(reviews.refundEligibility(oldPurchase, await Workspace.findById(old._id)).basis, "outside_window");

  // An upgrade refund reverts to the previous plan; the activation cannot be refunded before it.
  const up = await readyEvent(user, "wedding");
  const base = await activate(token, up, "free");
  const upRef = (await checkout(token, up, "pro")).body.reference;
  outcomes.set(upRef, {}); await verify(token, up, upRef);
  await act(base, { action: "open", note: "Refund requested." }); await act(base, { action: "approve_refund", note: "Within policy." });
  assert.equal((await act(base, { action: "record_refund", refundReference: "RFD_synthetic_4" })).body.code, "REFUND_ORDER");
  await act(upRef, { action: "open", note: "Refund requested." }); await act(upRef, { action: "approve_refund", note: "Within policy." });
  assert.equal((await act(upRef, { action: "record_refund", refundReference: "RFD_synthetic_5" })).status, 200);
  assert.equal((await Entitlement.findOne({ workspaceId: up._id })).tier, "free");
  assert.equal((await act(base, { action: "record_refund", refundReference: "RFD_synthetic_6" })).status, 200);
  assert.equal(await Entitlement.countDocuments({ workspaceId: up._id }), 0);
  assert.ok(externalAttempts === 0);
});

test("any event category, including online and custom events, pays, publishes and shows its host to invited guests", async () => {
  const { user, token } = await owner("universal@example.test");
  const make = (type, shared, host) => Workspace.create({ ownerUserId: user._id, type, setupState: "ready", host,
    shared: { title: `A ${type}`, eventDate: "2031-07-02", timezone: "Africa/Lagos", ...shared },
    invitationSettings: { template: "minimalist", accent: "#96702e", message: "Join us.", published: false } });
  const webinar = await make("seminar", { format: "virtual", onlineUrl: "https://meet.example.com/abc" }, { hostName: "Acme Academy" });
  const reunion = await make("custom", { locationState: "specified", locationName: "Old school hall", format: "hybrid", onlineUrl: "https://live.example.com/x" },
    { hostName: "Class of 2016", customCategory: "Class reunion" });
  for (const [event, tier] of [[webinar, "plus"], [reunion, "free"]]) {
    await activate(token, event, tier);
    assert.equal((await publish(token, event)).status, 200);
    const [guest] = await party(user, event, [2]);
    const slug = (await Invitation().findById(guest.id)).slug;
    const view = await invitations.publicView(slug);
    assert.equal(view.event.type, event.type);
    assert.equal(view.event.host.hostName, event.host.hostName);
    assert.equal(view.event.wedding, undefined); assert.equal(view.event.birthday, undefined);
    assert.equal(view.event.shared.onlineUrl, event.shared.onlineUrl);
  }
  assert.equal((await Workspace.findById(reunion._id)).host.customCategory, "Class reunion");
});

test("every design, original or new, is open to every event on every plan", async () => {
  const { user, token } = await owner("original-designs@example.test");
  const event = await readyEvent(user, "birthday");
  const save = async (template, published) => {
    const current = await Workspace.findById(event._id);
    return as(request(server).put(`/events/${event._id}/invitation`), token).send({ revision: current.__v, template, accent: "#d8b76a", message: "Celebrate with us.", published, rsvpDeadline: null });
  };
  // Anyone can choose and save one while preparing.
  const draft = await save("original-burgundy-velvet-filigree", false);
  assert.equal(draft.status, 200, JSON.stringify(draft.body)); assert.equal(draft.body.settings.template, "original-burgundy-velvet-filigree");
  // The lowest plan publishes what was once a Pro-only original, and a library design.
  const started = await checkout(token, event, "free"); outcomes.set(started.body.reference, {});
  assert.equal((await verify(token, event, started.body.reference)).status, 200);
  const pro = await save("original-burgundy-velvet-filigree", true);
  assert.equal(pro.status, 200, JSON.stringify(pro.body)); assert.equal((await Workspace.findById(event._id)).invitationSettings.published, true);
  assert.equal((await save("original-stardust", true)).status, 200);
  assert.equal((await save("aurora", true)).status, 200);
  assert.equal((await save("not-a-design", true)).status, 400);
});
