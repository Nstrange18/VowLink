// Real MongoDB (replica set) integration tests for event WhatsApp One-Send (Milestone 3).
// Run from server/: node --test integration/whatsapp-one-send-replica.test.cjs
// No network: external TCP and fetch are blocked, and dispatch uses a recording fake transport.
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const net = require("node:net");
const http = require("node:http");

for (const key of Object.keys(process.env)) {
  if (!/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|HOME|NODE_TEST_CONTEXT)$/i.test(key)) delete process.env[key];
}
// Real-looking WhatsApp credentials are present on purpose: outside production
// they must never be used.
Object.assign(process.env, { NODE_ENV: "test", JWT_SECRET: crypto.randomBytes(32).toString("hex"), JWT_REFRESH_SECRET: crypto.randomBytes(32).toString("hex"),
  EVENT_WORKSPACE_INVITATIONS_ENABLED: "true", PUBLIC_SITE_URL: "https://vowlink.example",
  WHATSAPP_PHONE_NUMBER_ID: "123456789", WHATSAPP_BUSINESS_ACCOUNT_ID: "987654321", WHATSAPP_ACCESS_TOKEN: "EAAG-synthetic-not-real",
  WHATSAPP_EVENT_TEMPLATE_APPROVED: "true", WHATSAPP_APP_SECRET: "synthetic-app-secret", WHATSAPP_USAGE_HASH_SECRET: "synthetic-hash-secret",
  PAYSTACK_SECRET_KEY: "sk_test_synthetic_one_send" });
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
let replica, server, User, Workspace, WorkspaceInvitation, Send, Batch, invitations, oneSend, transportModule, credits;

// Recording transport with the simulated outcome rules; delivery reports are
// applied by the tests, so timing is deterministic.
const dispatched = [];
const fakeTransport = {
  mode: "simulated",
  async send(payload) {
    dispatched.push(payload);
    const outcome = transportModule.simulatedOutcome(payload.to);
    if (outcome === "reject") throw Object.assign(new Error("rejected"), { providerRejected: true });
    if (outcome === "timeout") throw Object.assign(new Error("timeout"), { deliveryUnknown: true });
    return { messageId: `wamid.TEST.${crypto.randomBytes(8).toString("hex")}`, statusPlan: [] };
  },
};

async function grant(event, tier) {
  const EventPurchase = require("../models/EventPurchase"), EventEntitlement = require("../models/EventEntitlement");
  const reference = `vowlink-event-${crypto.randomUUID()}`;
  const purchase = await EventPurchase.create({ workspaceId: event._id, userId: event.ownerUserId, tier, amountKobo: 100, pricingVersion: "synthetic", reference, email: "synthetic@example.test", currency: "NGN", status: "success" });
  await EventEntitlement.create({ workspaceId: event._id, userId: event.ownerUserId, tier, purchaseId: purchase._id, reference, pricingVersion: "synthetic", activatedAt: new Date() });
}
const session = (user) => jwt.sign({ id: user._id, email: user.email, role: "user", accountMode: "events" }, process.env.JWT_SECRET, { expiresIn: "1h" });
const as = (req, token) => req.set("Authorization", `Bearer ${token}`);
async function owner(email, extra = {}) {
  const user = await User.create({ email, password: "synthetic-hash", displayName: "Synthetic owner", accountMode: "events", ...extra });
  return { user, token: session(user) };
}
async function proEvent(user, { tier = "pro", type = "conference", title = "Lagos Product Summit" } = {}) {
  const event = await Workspace.create({ ownerUserId: user._id, type, setupState: "ready",
    shared: { title, eventDate: "2031-10-14", startTime: "09:30", timezone: "Africa/Lagos", locationState: "specified", locationName: "Landmark Centre" },
    ...(type === "wedding" ? { wedding: { partner1Name: "Ada", partner2Name: "Tobi" } } : { host: { hostName: "Synthetic Product Co." } }),
    invitationSettings: { template: "minimalist", accent: "#96702e", message: "Join us.", published: true } });
  if (tier) await grant(event, tier);
  return event;
}
async function guest(user, event, guestName, phoneNumber) {
  const created = await invitations.createGuest(String(user._id), String(event._id), crypto.randomUUID(), { guestName, allowedGuests: 1, category: "Colleague" });
  if (phoneNumber !== undefined) await WorkspaceInvitation.updateOne({ _id: created.id }, { $set: { phoneNumber } });
  return created;
}
const credit = (user, sends) => User.updateOne({ _id: user._id }, { $set: { whatsappCloudExtraSends: sends } });
const usage = async (user) => credits.getEventWhatsAppUsage(await User.findById(user._id).lean());
const send = (token, event, guestIds, extra = {}) => as(request(server).post(`/events/${event._id}/whatsapp/batches`), token)
  .send({ guestIds, idempotencyKey: crypto.randomUUID(), consent: true, ...extra });
async function settled(token, event, batchId) {
  for (let i = 0; i < 100; i++) {
    const response = await as(request(server).get(`/events/${event._id}/whatsapp/batches/${batchId}`), token);
    if (response.body.batch?.status === "completed") return response.body;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error("Batch did not finish.");
}

before(async () => {
  replica = await startLocalReplica({ database: "vowlink_one_send_integration" });
  await mongoose.connect(replica.uri, { serverSelectionTimeoutMS: 10000 });
  User = require("../models/User"); Workspace = require("../models/EventWorkspace"); WorkspaceInvitation = require("../models/WorkspaceInvitation");
  Send = require("../models/WhatsAppEventSend"); Batch = require("../models/WhatsAppEventBatch");
  invitations = require("../services/workspaceInvitations"); oneSend = require("../services/eventWhatsApp");
  transportModule = require("../utils/eventWhatsAppTransport"); credits = require("../utils/whatsappCredits");
  await Promise.all([User.init(), Workspace.init(), WorkspaceInvitation.init(), Send.init(), Batch.init(), require("../models/WhatsAppPackCheckout").init(),
    require("../models/WhatsAppSendPackPurchase").init(), require("../models/WhatsAppOptOut").init()]);
  const app = express();
  app.use(express.json({ verify: (req, res, buffer) => { req.rawBody = buffer; } }));
  app.use("/events", require("../routes/eventRoutes"));
  app.use("/whatsapp", require("../routes/whatsappRoutes"));
  app.use("/invitations", require("../routes/invitationRoutes"));
  server = http.createServer(app);
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
}, { timeout: 60000 });
beforeEach(() => { dispatched.length = 0; transportModule.setEventWhatsAppTransport(fakeTransport); });
after(async () => {
  try {
    transportModule.setEventWhatsAppTransport(null);
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect(); await replica?.stop();
    assert.equal(externalAttempts, 0, "No external service calls are permitted.");
  } finally { net.Socket.prototype.connect = originalConnect; globalThis.fetch = originalFetch; }
});

test("outside production the default transport is simulated even with live credentials, and never fetches", async () => {
  transportModule.setEventWhatsAppTransport(null);
  assert.equal(transportModule.transportMode(), "simulated");
  const { user, token } = await owner("transport-owner@example.test");
  const event = await proEvent(user);
  await credit(user, 3);
  const one = await guest(user, event, "Default transport guest", "08031234562");
  const response = await send(token, event, [one.id]);
  assert.equal(response.status, 202);
  const done = await settled(token, event, response.body.batch.id);
  assert.equal(done.batch.counts.accepted, 1);
  assert.equal(externalAttempts, 0);
  // Simulated delivery reports arrive through the webhook handler.
  for (let i = 0; i < 80; i++) {
    if ((await Send.findOne({ batchId: response.body.batch.id })).status === "read") break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal((await Send.findOne({ batchId: response.body.batch.id })).status, "read");
});

test("A: Pro organizer sends to five guests with personalised messages and exact credit accounting", async () => {
  const { user, token } = await owner("pro-a@example.test");
  const event = await proEvent(user);
  await credit(user, 10);
  const guests = [];
  for (const [index, phone] of ["08031230001", "+234 803 123 0003", "0703-123-0005", "2348091230007", "08101230009"].entries()) guests.push(await guest(user, event, `Guest ${index + 1}`, phone));
  const overview = await as(request(server).get(`/events/${event._id}/whatsapp`), token);
  assert.equal(overview.status, 200);
  assert.equal(overview.body.access.available, true);
  assert.equal(overview.body.usage.remaining, 10);
  assert.equal(overview.body.guests.filter((item) => item.eligibility === "ready").length, 5);
  const message = overview.body.preview.text.split("\n\n")[0].replace("Hello {guest}, ", "");
  assert.match(message, /^you are specially invited to Lagos Product Summit, hosted by Synthetic Product Co on Tuesday,? 14 October 2031 at 9:30 AM\. Venue: Landmark Centre\.$/);
  assert.equal(overview.body.preview.buttonLabel, "Visit Invitation");
  assert.doesNotMatch(JSON.stringify(overview.body), /0803123|token|slug|phoneNumber/);

  const response = await send(token, event, guests.map((item) => item.id));
  assert.equal(response.status, 202);
  assert.equal(response.body.usage.remaining, 5);
  const done = await settled(token, event, response.body.batch.id);
  assert.equal(done.batch.counts.accepted, 5);
  assert.deepEqual(done.batch.credits, { reserved: 0, consumed: 5, refunded: 0 });
  assert.equal(dispatched.length, 5);
  for (const item of guests) {
    const payload = dispatched.find((entry) => entry.template.components[1].parameters[0].text === item.guestName);
    assert.ok(payload, item.guestName);
    assert.equal(payload.template.name, "vowlink_invitation");
    assert.equal(payload.template.components[2].parameters[0].text, item.token);
    assert.equal(payload.template.components[1].parameters[1].text, message);
  }
  assert.deepEqual(dispatched.map((item) => item.to).sort(), ["2347031230005", "2348031230001", "2348031230003", "2348091230007", "2348101230009"]);
  assert.equal((await usage(user)).used, 5);
  const delivered = await Send.findOne({ batchId: response.body.batch.id, guestName: "Guest 1" });
  await oneSend.applyProviderStatus(delivered.messageId, "delivered");
  await oneSend.applyProviderStatus(delivered.messageId, "sent"); // out of order: ignored
  assert.equal((await Send.findById(delivered._id)).status, "delivered");
  assert.equal((await WorkspaceInvitation.findById(delivered.guestId)).whatsappCloud.status, "delivered");
});

test("B: a repeated or simultaneous request never dispatches or charges twice", async () => {
  const { user, token } = await owner("pro-b@example.test");
  const event = await proEvent(user);
  await credit(user, 10);
  const guests = [await guest(user, event, "Twice A", "08031110002"), await guest(user, event, "Twice B", "08031110004")];
  const body = { guestIds: guests.map((item) => item.id), idempotencyKey: crypto.randomUUID(), consent: true };
  const [first, second] = await Promise.all([1, 2].map(() => as(request(server).post(`/events/${event._id}/whatsapp/batches`), token).send(body)));
  assert.deepEqual([first.status, second.status].sort(), [200, 202]);
  assert.equal(first.body.batch.id, second.body.batch.id);
  await settled(token, event, first.body.batch.id);
  const third = await as(request(server).post(`/events/${event._id}/whatsapp/batches`), token).send(body);
  assert.equal(third.status, 200); assert.equal(third.body.replay, true);
  // A new click (new key) for the same guests: already sent, nothing charged.
  const fourth = await send(token, event, guests.map((item) => item.id));
  assert.equal(fourth.status, 400); assert.equal(fourth.body.code, "NO_ELIGIBLE_GUESTS");
  // Two different batches racing for the same guest: only one claims it.
  const racer = await guest(user, event, "Racer", "08031110006");
  const race = await Promise.all([send(token, event, [racer.id]), send(token, event, [racer.id])]);
  assert.deepEqual(race.map((item) => item.status).sort(), [202, 400]);
  await settled(token, event, race.find((item) => item.status === 202).body.batch.id);
  assert.equal(dispatched.length, 3);
  assert.equal((await usage(user)).used, 3);
  assert.equal(await Batch.countDocuments({ workspaceId: event._id, status: "completed" }), 2);
});

test("C: insufficient credits block the whole send and explain how to buy more", async () => {
  const { user, token } = await owner("pro-c@example.test");
  const event = await proEvent(user);
  await credit(user, 2);
  const guests = [];
  for (const phone of ["08032220002", "08032220004", "08032220006"]) guests.push(await guest(user, event, `Short ${phone.slice(-1)}`, phone));
  const response = await send(token, event, guests.map((item) => item.id));
  assert.equal(response.status, 402);
  assert.equal(response.body.code, "INSUFFICIENT_CREDITS");
  assert.equal(response.body.details.needed, 3);
  assert.equal(response.body.details.usage.remaining, 2);
  assert.match(response.body.message, /Buy a send pack/);
  assert.equal(dispatched.length, 0);
  assert.equal((await usage(user)).used, 0);
  const overview = await as(request(server).get(`/events/${event._id}/whatsapp`), token);
  assert.equal(overview.body.guests.filter((item) => item.eligibility === "ready").length, 3, "claims are released");
  // A new events account gets no free credits from the Pro plan.
  const { user: fresh, token: freshToken } = await owner("pro-c-fresh@example.test");
  const freshEvent = await proEvent(fresh);
  const freshGuest = await guest(fresh, freshEvent, "Fresh guest", "08032220008");
  assert.equal((await as(request(server).get(`/events/${freshEvent._id}/whatsapp`), freshToken)).body.usage.remaining, 0);
  assert.equal((await send(freshToken, freshEvent, [freshGuest.id])).status, 402);
});

test("D: Classic and Plus events cannot use One-Send or buy credits, even through the API", async () => {
  // Even an account on the legacy wedding Pro plan cannot use it for a Plus event.
  const { user, token } = await owner("plus-d@example.test", { tier: "pro" });
  for (const tier of ["free", "plus", null]) {
    const event = await proEvent(user, { tier, title: `Event ${tier}` });
    const one = await guest(user, event, "Blocked guest", "08033330002");
    const response = await send(token, event, [one.id]);
    assert.equal(response.status, 403, String(tier)); assert.equal(response.body.code, "FEATURE_NOT_AVAILABLE");
    // The plan gate comes before every other check: never a 402 "buy credits" or a 400 for these plans.
    const empty = await send(token, event, []);
    assert.equal(empty.status, 403, `${tier} empty selection`); assert.equal(empty.body.code, "FEATURE_NOT_AVAILABLE");
    assert.equal((await as(request(server).post(`/events/${event._id}/whatsapp/packs`), token).send({ packId: "whatsapp_100" })).status, 403);
    const overview = await as(request(server).get(`/events/${event._id}/whatsapp`), token);
    assert.equal(overview.body.access.available, false); assert.deepEqual(overview.body.guests, []);
  }
  // A Plus event on an account with no credits at all is still told it needs Pro, not to buy credits.
  const { user: broke, token: brokeToken } = await owner("plus-d-nocredit@example.test");
  const plus = await proEvent(broke, { tier: "plus", title: "Plus no credits" });
  const blocked = await send(brokeToken, plus, [(await guest(broke, plus, "No credit guest", "08033330003")).id]);
  assert.equal(blocked.status, 403); assert.equal(blocked.body.code, "FEATURE_NOT_AVAILABLE");
  assert.equal(dispatched.length, 0);
});

test("E: organizers cannot see, send to or read the history of another organizer's guests", async () => {
  const a = await owner("owner-e1@example.test"), b = await owner("owner-e2@example.test");
  const eventA = await proEvent(a.user), eventB = await proEvent(b.user);
  await credit(a.user, 5); await credit(b.user, 5);
  const guestA = await guest(a.user, eventA, "Private A", "08034440002");
  const sent = await send(a.token, eventA, [guestA.id]);
  await settled(a.token, eventA, sent.body.batch.id);
  assert.equal((await as(request(server).get(`/events/${eventA._id}/whatsapp`), b.token)).status, 404);
  assert.equal((await as(request(server).get(`/events/${eventA._id}/whatsapp/batches/${sent.body.batch.id}`), b.token)).status, 404);
  assert.equal((await as(request(server).get(`/events/${eventB._id}/whatsapp/batches/${sent.body.batch.id}`), b.token)).status, 404);
  assert.equal((await send(b.token, eventA, [guestA.id])).status, 404);
  const crossed = await send(b.token, eventB, [guestA.id]);
  assert.equal(crossed.status, 400); assert.equal(crossed.body.code, "NO_ELIGIBLE_GUESTS");
  assert.equal((await as(request(server).put(`/events/${eventB._id}/whatsapp/guests/${guestA.id}/opt-out`), b.token).send({ optedOut: true })).status, 404);
  assert.equal(dispatched.length, 1);
  assert.equal((await usage(b.user)).used, 0);
});

test("F: invalid numbers, opt-outs, empty lists, provider failures and timeouts are handled without blind resends", async () => {
  const { user, token } = await owner("pro-f@example.test");
  const event = await proEvent(user);
  await credit(user, 20);
  const ok = await guest(user, event, "Fine", "08035550002");
  const none = await guest(user, event, "No phone", "");
  const bad = await guest(user, event, "Bad number", "0123");
  const notMobile = await guest(user, event, "Not mobile", "08221234567");
  const organizerOut = await guest(user, event, "Organizer opt-out", "08035550004");
  const replyOut = await guest(user, event, "Replied stop", "08035550006");
  const rejected = await guest(user, event, "Provider rejects", "08035550000");
  const timeout = await guest(user, event, "Provider timeout", "08035559999");
  const undelivered = await guest(user, event, "Undelivered", "08035551111");
  assert.equal((await as(request(server).put(`/events/${event._id}/whatsapp/guests/${organizerOut.id}/opt-out`), token).send({ optedOut: true })).status, 200);
  assert.equal(await oneSend.recordReplyOptOut({ from: "2348035550006", text: { body: "STOP" } }), true);
  assert.equal(await oneSend.recordReplyOptOut({ from: "2348035550002", text: { body: "Thanks, see you there" } }), false);

  assert.equal((await send(token, event, [])).body.code, "EMPTY_SELECTION");
  assert.equal((await send(token, event, [ok.id], { consent: false })).body.code, "CONSENT_REQUIRED");
  const all = [ok, none, bad, notMobile, organizerOut, replyOut, rejected, timeout, undelivered];
  const response = await send(token, event, all.map((item) => item.id));
  assert.equal(response.status, 202);
  assert.equal(response.body.usage.used, 4, "credits reserved only for the four sendable guests");
  const done = await settled(token, event, response.body.batch.id);
  const by = Object.fromEntries(done.batch.sends.map((item) => [item.guestName, item]));
  assert.equal(by["No phone"].skipReason, "no_phone");
  assert.equal(by["Bad number"].skipReason, "invalid_phone");
  assert.equal(by["Not mobile"].skipReason, "invalid_phone");
  assert.equal(by["Organizer opt-out"].skipReason, "opted_out");
  assert.equal(by["Replied stop"].skipReason, "opted_out");
  assert.equal(by["Provider rejects"].status, "failed"); assert.equal(by["Provider rejects"].creditState, "refunded");
  assert.equal(by["Provider timeout"].status, "unknown"); assert.equal(by["Provider timeout"].creditState, "reserved");
  assert.equal(by.Undelivered.status, "accepted");
  const later = await Send.findOne({ batchId: response.body.batch.id, guestName: "Undelivered" });
  await oneSend.applyProviderStatus(later.messageId, "failed", "Message undeliverable.");
  await oneSend.applyProviderStatus(later.messageId, "failed", "Message undeliverable."); // duplicate webhook
  const refunded = await Send.findById(later._id);
  assert.equal(refunded.status, "undelivered"); assert.equal(refunded.creditState, "refunded");
  assert.equal((await usage(user)).used, 2, "fine (consumed) + timeout (held)");
  // Retrying: the failed and undelivered guests may be sent again; the unknown one is never resent automatically.
  dispatched.length = 0;
  const retry = await send(token, event, [rejected.id, timeout.id, undelivered.id]);
  const retried = await settled(token, event, retry.body.batch.id);
  assert.equal(retried.batch.sends.find((item) => item.guestName === "Provider timeout").skipReason, "already_sent");
  assert.equal(dispatched.length, 2);
});

test("G: a simulated Paystack send-pack purchase adds credits to the right account exactly once", async () => {
  const checkouts = new Map();
  const paystack = require("../services/paystackClient");
  paystack.setPaystackAdapter({
    configured: () => true, mode: () => "test", secret: () => process.env.PAYSTACK_SECRET_KEY,
    async initialize(input) { checkouts.set(input.reference, input); return { authorizationUrl: `http://127.0.0.1/qa/${input.reference}`, accessCode: "x" }; },
    async verify(reference) { const c = checkouts.get(reference); return { reference, status: "success", amount: c.amount, currency: "NGN", domain: "test", customer: { email: c.email }, metadata: c.metadata, paid_at: new Date().toISOString() }; },
  });
  try {
    const { user, token } = await owner("buyer-g@example.test");
    const other = await owner("other-g@example.test");
    const event = await proEvent(user);
    const started = await as(request(server).post(`/events/${event._id}/whatsapp/packs`), token).send({ packId: "whatsapp_100" });
    assert.equal(started.status, 201); assert.equal(started.body.amountNgn, 5000); assert.equal(started.body.sends, 100);
    assert.equal(checkouts.get(started.body.reference).amount, 500000);
    assert.equal((await as(request(server).post(`/events/${event._id}/whatsapp/packs/${started.body.reference}/verify`), other.token)).status, 404);
    const results = await Promise.all([1, 2, 3].map(() => as(request(server).post(`/events/${event._id}/whatsapp/packs/${started.body.reference}/verify`), token)));
    assert.ok(results.every((item) => item.status === 200 && item.body.status === "success"));
    assert.equal(await oneSend.applyPackWebhook((await paystack.paystack().verify(started.body.reference))), true);
    assert.equal((await usage(user)).extra, 100);
    assert.equal((await usage(other.user)).extra, 0);
    const purchase = await require("../models/WhatsAppSendPackPurchase").findOne({ reference: started.body.reference });
    assert.equal(String(purchase.workspaceId), String(event._id)); assert.equal(purchase.amountInNgn, 5000);
    // A tampered amount is rejected and adds nothing.
    const tampered = await as(request(server).post(`/events/${event._id}/whatsapp/packs`), token).send({ packId: "whatsapp_250" });
    checkouts.get(tampered.body.reference).amount = 100;
    const rejected = await as(request(server).post(`/events/${event._id}/whatsapp/packs/${tampered.body.reference}/verify`), token);
    assert.equal(rejected.body.status, "rejected");
    assert.equal((await usage(user)).extra, 100);
    assert.equal((await as(request(server).post(`/events/${event._id}/whatsapp/packs`), token).send({ packId: "whatsapp_999" })).status, 400);
  } finally { paystack.setPaystackAdapter(null); }
});

test("H: a legacy Pro's complimentary sends stay with the wedding; purchased credits are shared; legacy webhooks keep working", async () => {
  const { user, token } = await owner("legacy-h@example.test", { tier: "pro" });
  const Invitation = require("../models/Invitation");
  assert.equal(credits.getWhatsAppUsage(user).remaining, 100, "legacy complimentary sends unchanged");
  const event = await proEvent(user);
  assert.equal((await usage(user)).remaining, 0, "complimentary sends are not an allowance for other events");
  const one = await guest(user, event, "Shared wallet", "08036660002");
  const refused = await send(token, event, [one.id]);
  assert.equal(refused.status, 402); assert.equal(refused.body.code, "INSUFFICIENT_CREDITS");
  assert.equal((await User.findById(user._id).lean()).whatsappCloudSendsUsed, 0, "a refused event send charges nothing");
  await credit(user, 5);
  assert.equal((await usage(user)).remaining, 5, "purchased credits are usable by events");
  await settled(token, event, (await send(token, event, [one.id])).body.batch.id);
  const after = await User.findById(user._id).lean();
  assert.equal(after.whatsappCloudIncludedSends, 100, "included balance untouched");
  assert.equal(after.whatsappCloudSendsUsed, 0, "the wedding's counter is untouched by event sends");
  assert.equal(after.whatsappEventSendsUsed, 1);
  assert.equal(credits.getWhatsAppWallet(after).complimentaryRemaining, 100, "the wedding keeps all 100 complimentary sends");
  assert.equal(credits.getWhatsAppUsage(after).remaining, 104, "the wedding sees its 100 plus the 4 shared purchased credits left");
  assert.equal((await Send.findOne({ guestId: one.id })).creditPool, "purchased");
  // Signed Meta webhook: event message and a legacy invitation in the same delivery.
  const legacy = await Invitation.create({ userId: user._id, guestName: "Legacy guest", slug: `legacy-${crypto.randomUUID().slice(0, 8)}`, greeting: "Dear", customMessage: "Hi", allowedGuests: 1,
    whatsappMessageId: "wamid.LEGACY.1", whatsappStatus: "queued" });
  const sendRecord = await Send.findOne({ guestId: one.id });
  const body = { entry: [{ changes: [{ value: { statuses: [{ id: sendRecord.messageId, status: "delivered" }, { id: "wamid.LEGACY.1", status: "delivered" }] } }] }] };
  const raw = JSON.stringify(body);
  const signature = `sha256=${crypto.createHmac("sha256", process.env.WHATSAPP_APP_SECRET).update(raw).digest("hex")}`;
  const hook = await request(server).post("/whatsapp/webhook").set("content-type", "application/json").set("x-hub-signature-256", signature).send(raw);
  assert.equal(hook.status, 200);
  assert.equal((await Send.findById(sendRecord._id)).status, "delivered");
  assert.equal((await Invitation.findById(legacy._id)).whatsappStatus, "delivered");
  assert.equal((await request(server).post("/whatsapp/webhook").set("content-type", "application/json").set("x-hub-signature-256", "sha256=" + "0".repeat(64)).send(raw)).status, 403);
});

test("I: send history and statuses survive a refresh, and interrupted batches recover without resending", async () => {
  const { user, token } = await owner("pro-i@example.test");
  const event = await proEvent(user);
  await credit(user, 10);
  const guests = [await guest(user, event, "History 1", "08037770002"), await guest(user, event, "History 2", "08037770004")];
  const sent = await send(token, event, guests.map((item) => item.id));
  await settled(token, event, sent.body.batch.id);
  const list = await as(request(server).get(`/events/${event._id}/whatsapp/batches`), token);
  assert.equal(list.body.batches[0].id, sent.body.batch.id); assert.equal(list.body.batches[0].counts.accepted, 2);
  const overview = await as(request(server).get(`/events/${event._id}/whatsapp`), token);
  assert.ok(overview.body.guests.every((item) => item.whatsappStatus === "accepted" && item.eligibility === "already_sent"));
  // Simulate a server that stopped mid-batch: one message in flight, one never attempted.
  const interrupted = await guest(user, event, "In flight", "08037770006"), waiting = await guest(user, event, "Waiting", "08037770008");
  const batch = await Batch.create({ workspaceId: event._id, userId: user._id, idempotencyKey: crypto.randomUUID(), status: "processing", requested: 2, creditsReserved: 2,
    transport: "simulated", consentConfirmedAt: new Date(), heartbeatAt: new Date(Date.now() - 5 * 60 * 1000) });
  await User.updateOne({ _id: user._id }, { $inc: { whatsappCloudSendsUsed: 2 } });
  for (const [item, status] of [[interrupted, "dispatching"], [waiting, "pending"]]) {
    await WorkspaceInvitation.updateOne({ _id: item.id }, { $set: { whatsappCloud: { status, batchId: batch._id } } });
    await Send.create({ batchId: batch._id, workspaceId: event._id, userId: user._id, guestId: item.id, guestName: item.guestName, status, creditState: "reserved" });
  }
  dispatched.length = 0;
  const recovered = await settled(token, event, String(batch._id));
  const by = Object.fromEntries(recovered.batch.sends.map((item) => [item.guestName, item]));
  assert.equal(by["In flight"].status, "unknown");
  assert.equal(by.Waiting.status, "accepted");
  assert.equal(dispatched.length, 1);
});

test("J: an original Classic wedding keeps the bigger of one link or 20 guests, and its complimentary-free wallet; Pro keeps 100 complimentary sends for the wedding", async () => {
  const legacyToken = (user) => jwt.sign({ id: user._id, email: user.email, role: "user" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  const classic = await User.create({ email: "legacy-classic-j@example.test", password: "synthetic-hash", partner1Name: "Ada", partner2Name: "Tobi", tier: "free" });
  const create = (user, guestName) => as(request(server).post("/invitations"), legacyToken(user)).send({ guestName, greeting: "Dear", customMessage: "Join us", allowedGuests: 1 });
  assert.equal((await create(classic, "Everyone")).status, 201, "the one Classic link");
  // Whichever is bigger (D3): more links are fine while the guests stay within 20 people.
  assert.equal((await create(classic, "Second link")).status, 201, "a second link within 20 guests");
  const big = await as(request(server).post("/invitations"), legacyToken(classic)).send({ guestName: "Big family", greeting: "Dear", customMessage: "Join us", allowedGuests: 19 });
  assert.equal(big.status, 403); assert.match(big.body.message, /1 invitation link, or up to 20 guests/);
  assert.equal(credits.getWhatsAppWallet(await User.findById(classic._id).lean()).complimentary, 0, "Classic has no complimentary sends");
  const pro = await User.create({ email: "legacy-pro-j@example.test", password: "synthetic-hash", partner1Name: "Ada", partner2Name: "Tobi", tier: "pro" });
  const reserved = await credits.reserveWhatsAppSendCredit(pro._id);
  assert.equal(reserved.reserved, true, "the wedding spends its complimentary sends");
  const after = await User.findById(pro._id).lean();
  assert.deepEqual([credits.getWhatsAppWallet(after).complimentaryRemaining, credits.getEventWhatsAppUsage(after).remaining], [99, 0]);
});

test("K: an original wedding bought after unified limits launch counts people across many links; party sizes count; replies are not capped per link", async () => {
  const legacyToken = (user) => jwt.sign({ id: user._id, email: user.email, role: "user" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  const classic = await User.create({ email: "legacy-people-k@example.test", password: "synthetic-hash", partner1Name: "Ada", partner2Name: "Tobi", tier: "free", planLimitModel: "people" });
  const token = legacyToken(classic);
  const create = (guestName, allowedGuests) => as(request(server).post("/invitations"), token).send({ guestName, greeting: "Dear", customMessage: "Join us", allowedGuests });
  for (let i = 1; i <= 6; i += 1) assert.equal((await create(`Family ${i}`, 3)).status, 201, `link ${i}`);
  const over = await create("Family 7", 3);
  assert.equal(over.status, 403); assert.match(over.body.message, /Classic plan includes 20 guests .* invited 18; this would add 3/);
  assert.equal((await create("Friend", 2)).status, 201, "exactly 20 people");
  const link = await mongoose.model("Invitation").findOne({ userId: classic._id, guestName: "Friend" });
  const grow = await as(request(server).put(`/invitations/${link._id}`), token).send({ allowedGuests: 3 });
  assert.equal(grow.status, 403, "a larger party on an existing link is limited too");
  // A grandfathered Classic keeps whichever is bigger: its single link, or 20 guests over several links.
  const older = await User.create({ email: "legacy-links-k@example.test", password: "synthetic-hash", partner1Name: "Ada", partner2Name: "Tobi", tier: "free" });
  const olderCreate = (guestName, allowedGuests = 8) => as(request(server).post("/invitations"), legacyToken(older)).send({ guestName, greeting: "Dear", customMessage: "Join us", allowedGuests });
  assert.equal((await olderCreate("Everyone", 30)).status, 201, "one link of any party size, as before");
  const bigger = await User.create({ email: "legacy-bigger-k@example.test", password: "synthetic-hash", partner1Name: "Ada", partner2Name: "Tobi", tier: "free" });
  const biggerCreate = (guestName) => as(request(server).post("/invitations"), legacyToken(bigger)).send({ guestName, greeting: "Dear", customMessage: "Join us", allowedGuests: 8 });
  assert.equal((await biggerCreate("Everyone")).status, 201);
  assert.equal((await biggerCreate("Second")).status, 201, "16 guests over two links");
  assert.equal((await biggerCreate("Third")).status, 403, "24 guests is past both allowances");
});
