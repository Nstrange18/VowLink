// Real MongoDB (replica set) integration tests for online cash gifts with VowLink's 5%.
// Run from server/: node --test integration/gift-payments-replica.test.cjs
// Paystack is replaced by an in-process adapter that answers like Paystack test mode;
// nothing leaves the machine. The adapter's numbers copy a real Paystack test-mode split
// payment (22 December 2026): asked NGN 10,500 with a NGN 500 transaction charge, the guest
// paid NGN 10,761.43 and the subaccount's share was exactly NGN 10,000.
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
  EVENT_WORKSPACE_INVITATIONS_ENABLED: "true", PAYSTACK_SECRET_KEY: SECRET, PUBLIC_SITE_URL: "http://localhost:5300", ONLINE_GIFTS_ENABLED: "true", EMAIL_DELIVERY: "log" });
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
let replica, server, User, Workspace, Entitlement, Gift, Payout, Invitation, invitations;

// --- Synthetic Paystack ---------------------------------------------------------------
const checkouts = new Map(), outcomes = new Map(), subaccounts = new Map(), refunds = new Map(), ids = new Map(), verifiedCodes = new Map(), calls = [];
const idOf = (reference) => { if (!ids.has(reference)) ids.set(reference, 7000000 + ids.size); return ids.get(reference); };
const BANKS = [{ name: "Zenith Bank", code: "057", active: true, currency: "NGN" }, { name: "Access Bank", code: "044", active: true, currency: "NGN" }, { name: "Zenith Bank", code: "057", active: true, currency: "NGN" }];
const NAMES = { "0123456789": "ADA OKAFOR TOBI", "0987654321": "ADA OKAFOR" };
// Paystack with "Pass fees to customers": the guest pays request + fee; the subaccount gets
// request - transaction_charge; VowLink keeps transaction_charge.
const feeOn = (request) => { let total = Math.floor((request * 1000 + 984) / 985); if (total >= 250000) total = Math.floor(((request + 10000) * 1000 + 984) / 985); return Math.min(total - request, 200000); };
const transactionFor = (reference, overrides = {}) => {
  const c = checkouts.get(reference);
  const fee = feeOn(c.amount);
  return { id: idOf(reference), reference, status: "success", domain: "test", currency: "NGN", channel: "card", paid_at: new Date().toISOString(),
    amount: c.amount + fee, requested_amount: c.amount, fees: fee, customer: { email: c.email }, metadata: { ...c.metadata },
    subaccount: { subaccount_code: c.split.subaccount }, // Shape seen on a real Paystack test split, 22 December 2026: integration arrives as text and
    // the bearer is reported as "customer" because the account passes fees to customers.
    fees_split: { paystack: fee, integration: String(c.split.transactionCharge), subaccount: c.amount - c.split.transactionCharge,
      params: { bearer: "customer", transaction_charge: String(c.split.transactionCharge), percentage_charge: "5" } }, ...overrides };
};
const adapter = {
  configured: () => true, mode: () => "test", secret: () => SECRET,
  async initialize(input) {
    checkouts.set(input.reference, input);
    return { authorizationUrl: `https://checkout.paystack.com/synthetic${checkouts.size}`, accessCode: `ac_${checkouts.size}` };
  },
  async verify(reference) {
    calls.push(["verify", reference]);
    const outcome = outcomes.get(reference);
    return typeof outcome === "function" ? outcome() : transactionFor(reference, outcome || { status: "ongoing" });
  },
  // Like GET /refund?transaction=<id>: every refund on that payment, whatever its status.
  async refunds(id) { const reference = [...ids].find(([, value]) => String(value) === String(id))?.[0]; return (refunds.get(reference) || []).map((item) => ({ transaction_reference: reference, ...item })); },
  async listBanks() { calls.push(["banks"]); return BANKS; },
  async resolveAccount({ accountNumber, bankCode }) {
    if (!NAMES[accountNumber] || !["057", "044"].includes(bankCode)) throw Object.assign(new Error("We could not find that account."), { status: 400 });
    return { account_number: accountNumber, account_name: NAMES[accountNumber] };
  },
  async createSubaccount(input) { const code = `ACCT_synthetic${subaccounts.size + 1}`; subaccounts.set(code, input); calls.push(["create", code]); return { subaccount_code: code, is_verified: false }; },
  async fetchSubaccount(code) { calls.push(["fetch", code]); if (verifiedCodes.get(code) === "down") throw Object.assign(new Error("Paystack is down."), { status: 502 }); return { subaccount_code: code, is_verified: verifiedCodes.get(code) === true }; },
  async updateSubaccount(code, input) { subaccounts.set(code, { ...subaccounts.get(code), ...input }); calls.push(["update", code, input.accountNumber]); verifiedCodes.delete(code); return { subaccount_code: code, is_verified: false }; },
};

// --- Helpers ------------------------------------------------------------------------------
const tokenOf = (user) => jwt.sign({ id: user._id, email: user.email, role: "user" }, process.env.JWT_SECRET, { expiresIn: "1h" });
const as = (req, user) => req.set("Authorization", `Bearer ${tokenOf(user)}`);
const PASSWORD = "Synthetic123!";
async function organizer(email, extra = {}) {
  return User.create({ email, password: await bcrypt.hash(PASSWORD, 4), displayName: "Ada & Tobi", accountMode: "events", ...extra });
}
async function paidEvent(user, gifts = { enabled: true, note: "Thank you!", bankName: "Zenith Bank", accountName: "Ada Okafor", accountNumber: "0123456789" }) {
  const event = await Workspace.create({ ownerUserId: user._id, type: "wedding", setupState: "ready",
    shared: { title: "Ada & Tobi", eventDate: "2031-07-02", timezone: "Africa/Lagos", locationState: "to_be_announced" }, wedding: { partner1Name: "Ada", partner2Name: "Tobi" },
    invitationSettings: { template: "minimalist", accent: "#96702e", message: "Celebrate with us.", published: true }, gifts });
  await Entitlement.create({ workspaceId: event._id, userId: user._id, tier: "free", purchaseId: new mongoose.Types.ObjectId(), reference: `synthetic-${crypto.randomUUID()}`, pricingVersion: "synthetic", activatedAt: new Date() });
  const guest = await invitations.createGuest(String(user._id), String(event._id), crypto.randomUUID(), { guestName: "Guest One", allowedGuests: 1, category: "Guest" });
  const saved = await require("../models/WorkspaceInvitation").findOne({ workspaceId: event._id });
  return { event, token: saved.slug, guest };
}
async function withPayout(user, accountNumber = "0123456789") {
  const check = await as(request(server).post("/gifts/payout-account/check"), user).send({ bankCode: "057", accountNumber });
  assert.equal(check.status, 200, JSON.stringify(check.body));
  const saved = await as(request(server).put("/gifts/payout-account"), user).send({ bankCode: "057", accountNumber, confirmedName: check.body.accountName });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  return saved.body;
}
const guestGift = (token, body = {}) => request(server).post(`/gifts/event/${token}`).send({ amount: 10000, guestName: "Kemi", guestEmail: "kemi@example.com", message: "Congratulations!", ...body });
function webhook(data, type = "charge.success") {
  const body = { event: type, data };
  const signature = crypto.createHmac("sha512", SECRET).update(JSON.stringify(body)).digest("hex");
  return request(server).post("/auth/paystack/webhook").set("x-paystack-signature", signature).send(body);
}

before(async () => {
  replica = await startLocalReplica({ database: "vowlink_gift_payments_integration" });
  await mongoose.connect(replica.uri, { serverSelectionTimeoutMS: 10000 });
  User = require("../models/User"); Workspace = require("../models/EventWorkspace"); Entitlement = require("../models/EventEntitlement");
  Gift = require("../models/GiftPayment"); Payout = require("../models/PayoutAccount"); Invitation = require("../models/Invitation");
  invitations = require("../services/workspaceInvitations");
  await Promise.all([User, Workspace, Entitlement, Gift, Payout, Invitation, require("../models/WorkspaceInvitation"), require("../models/RSVP")].map((model) => model.init()));
  require("../services/paystackClient").setPaystackAdapter(adapter);
  const app = express(); app.set("trust proxy", 1); app.use(express.json()); // as in server.js
  app.use("/gifts", require("../routes/giftRoutes"));
  app.use("/public-events", require("../routes/publicEventRoutes"));
  app.use("/events", require("../routes/eventRoutes"));
  app.use("/invitations", require("../routes/invitationRoutes"));
  app.use("/auth", require("../routes/authRoutes"));
  app.use("/admin", require("../routes/adminRoutes").admin);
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

// --- Payout account -------------------------------------------------------------------------
test("payout account: confirm the name Paystack returns, keep only the last 4 digits, password to change", async () => {
  const user = await organizer("payout@example.com");
  assert.deepEqual((await as(request(server).get("/gifts/banks"), user)).body.banks, [{ code: "044", name: "Access Bank" }, { code: "057", name: "Zenith Bank" }]);
  assert.equal((await as(request(server).post("/gifts/payout-account/check"), user).send({ bankCode: "057", accountNumber: "1111111111" })).status, 400);
  assert.equal((await as(request(server).post("/gifts/payout-account/check"), user).send({ bankCode: "057", accountNumber: "12345" })).status, 400);
  const wrongName = await as(request(server).put("/gifts/payout-account"), user).send({ bankCode: "057", accountNumber: "0123456789", confirmedName: "SOMEONE ELSE" });
  assert.equal(wrongName.status, 409);
  assert.equal(await Payout.countDocuments({ userId: user._id }), 0);
  const saved = await withPayout(user);
  assert.deepEqual({ ...saved, updatedAt: undefined }, { configured: true, bankName: "Zenith Bank", accountName: "ADA OKAFOR TOBI", last4: "6789", mode: "test", verified: false, updatedAt: undefined });
  const stored = await Payout.findOne({ userId: user._id }).lean();
  assert.equal(JSON.stringify(stored).includes("0123456789"), false, "the full account number is not stored");
  assert.deepEqual(subaccounts.get(stored.subaccountCode), { businessName: "Ada & Tobi", bankCode: "057", accountNumber: "0123456789", percentageCharge: 5, description: `VowLink gifts for account ${user._id}` });
  // Changing it needs the password.
  const change = (password) => as(request(server).put("/gifts/payout-account"), user).send({ bankCode: "057", accountNumber: "0987654321", confirmedName: "ADA OKAFOR", ...(password ? { password } : {}) });
  assert.equal((await change()).status, 400);
  assert.equal((await change("wrong")).status, 400);
  const changed = await change(PASSWORD);
  assert.equal(changed.status, 200); assert.equal(changed.body.last4, "4321");
  const after = await Payout.findOne({ userId: user._id }).lean();
  assert.equal(after.subaccountCode, stored.subaccountCode, "the same Paystack subaccount is updated");
  assert.equal(after.changes.length, 1);
  assert.deepEqual(calls.filter((c) => c[1] === stored.subaccountCode).map((c) => c[0]), ["create", "update"]);
});

test("new and changed payout accounts wait on the admin list until Paystack says they are verified", async () => {
  const Notification = require("../models/Notification");
  const staff = async (email, adminRoles) => { const user = await User.create({ email, password: "x", role: "admin", adminRoles }); return (req) => req.set("Authorization", `Bearer ${jwt.sign({ id: user._id, email, role: "admin" }, process.env.JWT_SECRET, { expiresIn: "1h" })}`); };
  const finance = await staff("verify-finance@example.com", ["finance"]), support = await staff("verify-support@example.com", ["support"]);
  const couple = await organizer("verify-couple@example.com"), other = await organizer("verify-other@example.com");
  await paidEvent(couple, { enabled: true, online: true });
  await withPayout(couple); await withPayout(other);
  const { subaccountCode: code } = await Payout.findOne({ userId: couple._id }), { subaccountCode: otherCode } = await Payout.findOne({ userId: other._id });
  const list = async () => (await finance(request(server).get("/admin/gifts/payout-accounts"))).body;
  const row = async () => (await list()).accounts.find((item) => item.subaccountCode === code);
  const alerts = async () => (await Notification.find({ body: new RegExp(`^${code}:`) }).lean()).filter((item) => item.dedupeKey.includes("payout-account"));
  const refresh = async () => (await finance(request(server).post("/admin/gifts/payout-accounts/refresh"))).body;
  const coupleView = async () => (await as(request(server).get("/gifts/payout-account"), couple)).body.account.verified;

  const listed = await row();
  assert.deepEqual([listed.ownerName, listed.ownerEmail, listed.events, listed.bankName, listed.last4, listed.changed], ["Ada & Tobi", "verify-couple@example.com", ["Ada & Tobi"], "Zenith Bank", "6789", false]);
  assert.equal(JSON.stringify(await list()).includes("0123456789"), false, "no full account number");
  const first = await alerts();
  assert.ok(first.length >= 1); assert.match(first[0].body, /Zenith Bank, account ending 6789/); assert.equal(first[0].link, "/super-admin/payments?view=payouts");
  assert.equal(JSON.stringify(first).includes("0123456789"), false);

  // Support can look, only the payment reviewers can refresh, and couples can do neither.
  assert.equal((await support(request(server).get("/admin/gifts/payout-accounts"))).status, 200);
  assert.equal((await support(request(server).post("/admin/gifts/payout-accounts/refresh"))).status, 403);
  assert.equal((await as(request(server).get("/admin/gifts/payout-accounts"), couple)).status, 403);

  // Still unverified, then one is verified while Paystack does not answer for the other.
  assert.equal((await refresh()).result.verified, 0); assert.equal(await coupleView(), false);
  verifiedCodes.set(code, true); verifiedCodes.set(otherCode, "down");
  const after = await refresh();
  assert.deepEqual([after.result.verified, after.result.failed], [1, 1]);
  assert.equal(await row(), undefined); assert.equal(await coupleView(), true);
  assert.ok((await list()).accounts.some((item) => item.subaccountCode === otherCode), "a failed check changes nothing");
  assert.equal((await finance(request(server).get("/admin/gifts/held"))).body.payoutAccounts, (await list()).total);
  // Verified accounts are not asked about again.
  const asked = () => calls.filter((call) => call[0] === "fetch" && call[1] === code).length, before = asked();
  await refresh(); assert.equal(asked(), before);

  // Changing the bank account starts it over, with a new alert.
  const changed = await as(request(server).put("/gifts/payout-account"), couple).send({ bankCode: "057", accountNumber: "0987654321", confirmedName: "ADA OKAFOR", password: PASSWORD });
  assert.equal(changed.body.verified, false);
  assert.deepEqual([(await row()).changed, (await row()).last4], [true, "4321"]);
  assert.equal((await alerts()).length, first.length * 2);
});

test("a verification answer about the old bank account is not kept when the couple changes it meanwhile", async () => {
  const couple = await organizer("verify-race@example.com");
  await withPayout(couple);
  const { subaccountCode: code } = await Payout.findOne({ userId: couple._id });
  const normal = adapter.fetchSubaccount;
  adapter.fetchSubaccount = async (asked) => {
    if (asked !== code) return normal(asked);
    await Payout.updateOne({ subaccountCode: code }, { $set: { last4: "4321" }, $push: { changes: { at: new Date(), bankName: "Zenith Bank", last4: "4321" } } });
    return { subaccount_code: code, is_verified: true };
  };
  try { await require("../services/payoutAccounts").refreshVerification({ limit: 500 }); } finally { adapter.fetchSubaccount = normal; }
  assert.equal((await Payout.findOne({ subaccountCode: code })).verified, false);
});

// --- Guest page and checkout ----------------------------------------------------------------
test("with online gifts on, guests see no account number and pay gift + 5% + Paystack fee; the couple gets exactly the gift", async () => {
  const user = await organizer("couple@example.com");
  const { event, token } = await paidEvent(user);
  const guestView = async () => (await request(server).get(`/public-events/invitations/${token}`)).body.content.gifts;
  assert.equal((await guestView()).accountNumber, "0123456789", "online gifts off: bank details shown as today");
  // Turning online gifts on needs a payout account first.
  assert.equal((await as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: true })).status, 409);
  assert.equal((await guestGift(token)).status, 404);
  await withPayout(user);
  assert.equal((await as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: true })).status, 200);
  assert.deepEqual(await guestView(), { note: "Thank you!", online: { minNgn: 1000, maxNgn: 5000000, feePercent: 5 } });

  // Saving the gift note keeps online gifts on, and a note alone is no longer required.
  const revision = (await Workspace.findById(event._id)).__v;
  const note = await as(request(server).put(`/events/${event._id}/gifts`), user).send({ revision, enabled: true, note: "", bankName: "", accountName: "", accountNumber: "" });
  assert.equal(note.status, 200, JSON.stringify(note.body)); assert.equal(note.body.content.gifts.online, true);

  assert.deepEqual((await request(server).get("/gifts/quote?amount=10000")).body, { giftNgn: 10000, serviceFeeNgn: 761.43, totalNgn: 10761.43, vowlinkFeeNgn: 500, paystackFeeNgn: 261.43, coupleReceivesNgn: 10000, minNgn: 1000, maxNgn: 5000000 });
  assert.equal((await guestGift(token, { amount: 999 })).status, 400);
  assert.equal((await guestGift(token, { guestEmail: "not-an-email" })).status, 400);
  assert.equal((await guestGift(token, { giftKobo: 1 })).status, 400, "no client-set amounts");

  const started = await guestGift(token, { hideName: true });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal(started.body.totalNgn, 10761.43);
  const checkout = checkouts.get(started.body.reference);
  assert.equal(checkout.amount, 1050000, "VowLink asks for the gift + 5%; Paystack adds its own fee");
  assert.deepEqual(checkout.split, { subaccount: (await Payout.findOne({ userId: user._id })).subaccountCode, transactionCharge: 50000, bearer: "account" });
  assert.match(checkout.callbackUrl, new RegExp(`/event-invite/${token}\\?gift=vowlink-gift-`));

  // Pending until Paystack says otherwise; the guest's status check settles it once.
  assert.equal((await request(server).get(`/gifts/status/${started.body.reference}`)).body.status, "pending");
  outcomes.set(started.body.reference, {});
  assert.equal((await webhook({ reference: started.body.reference, status: "success", metadata: { paymentType: "cash_gift" } })).status, 200);
  assert.equal((await webhook({ reference: started.body.reference, status: "success", metadata: { paymentType: "cash_gift" } })).status, 200);
  const gift = await Gift.findOne({ reference: started.body.reference }).lean();
  assert.equal(gift.status, "paid"); assert.equal(gift.verifiedVia, "webhook");
  assert.deepEqual([gift.giftKobo, gift.coupleShareKobo, gift.vowlinkShareKobo, gift.paidAmountKobo, gift.paystackFeeKobo], [1000000, 1000000, 50000, 1076143, 26143]);
  assert.deepEqual((await request(server).get(`/gifts/status/${started.body.reference}`)).body, { status: "paid", giftNgn: 10000, totalNgn: 10761.43 });

  const list = (await as(request(server).get(`/gifts/events/${event._id}`), user)).body;
  assert.deepEqual([list.totalNgn, list.count, list.online, list.payout.last4], [10000, 1, true, "6789"]);
  assert.deepEqual(Object.keys(list.gifts[0]).sort(), ["amountNgn", "guestName", "hideName", "id", "message", "paidAt", "status"]);
  // Another account cannot read this event's gifts.
  const stranger = await organizer("stranger@example.com");
  assert.equal((await as(request(server).get(`/gifts/events/${event._id}`), stranger)).status, 404);
});

test("payments that do not match are held for review, never shown to the couple as received", async () => {
  const user = await organizer("held@example.com");
  const { event, token } = await paidEvent(user);
  await withPayout(user);
  await as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: true });
  const cases = [
    ["couple's share short", (c) => ({ fees_split: { paystack: 26143, integration: 150000, subaccount: 900000 } }), /couple's share/],
    ["wrong subaccount", () => ({ subaccount: { subaccount_code: "ACCT_someoneelse" } }), /payout account/],
    ["no split reported", () => ({ fees_split: null }), /did not report/],
    ["split as a JSON string is read", (c) => ({ fees_split: JSON.stringify({ paystack: 26143, integration: 50000, subaccount: 1000000 }) }), null],
    ["requested amount changed", () => ({ requested_amount: 1000000, amount: 1026000, fees: 26000 }), /quote/],
    ["live payment on a test gift", () => ({ domain: "live" }), /mode/],
    ["other currency", () => ({ currency: "USD" }), /Currency/],
    ["metadata for another gift", () => ({ metadata: { paymentType: "cash_gift", giftId: String(new mongoose.Types.ObjectId()) } }), /do not match/],
  ];
  for (const [label, override, reason] of cases) {
    const started = await guestGift(token);
    outcomes.set(started.body.reference, override(checkouts.get(started.body.reference)));
    await webhook({ reference: started.body.reference, status: "success", metadata: { paymentType: "cash_gift" } });
    const gift = await Gift.findOne({ reference: started.body.reference }).lean();
    if (!reason) { assert.equal(gift.status, "paid", label); continue; }
    assert.equal(gift.status, "held", label); assert.match(gift.holdReason, reason, label);
    assert.equal((await request(server).get(`/gifts/status/${started.body.reference}`)).body.status, "checking", label);
  }
  const list = (await as(request(server).get(`/gifts/events/${event._id}`), user)).body;
  assert.equal(list.count, 1, "only the matching payment counts");
  // A declined card is failed, not held.
  const declined = await guestGift(token);
  outcomes.set(declined.body.reference, { status: "failed", gateway_response: "Declined" });
  assert.equal((await request(server).get(`/gifts/status/${declined.body.reference}`)).body.status, "failed");
  // A webhook body claiming success is not trusted: the verify API still says "ongoing".
  const unpaid = await guestGift(token);
  await webhook({ ...transactionForCheckout(unpaid.body.reference), status: "success" });
  assert.equal((await Gift.findOne({ reference: unpaid.body.reference })).status, "pending");

  const admin = await require("../services/giftPayments").adminReport({});
  assert.equal(admin.held.length >= 7, true);
  assert.equal(admin.totals.commissionNgn >= 500, true);
});
function transactionForCheckout(reference) { const c = checkouts.get(reference); return { reference, amount: c.amount, metadata: c.metadata, domain: "test", currency: "NGN" }; }

test("a guest who retries after a declined card is recorded once, by webhook or on return", async () => {
  const user = await organizer("retry@example.com");
  const { event, token } = await paidEvent(user);
  await withPayout(user);
  await as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: true });
  const status = async (reference) => (await request(server).get(`/gifts/status/${reference}`)).body.status;
  for (const via of ["webhook", "status"]) {
    const { reference } = (await guestGift(token).set("X-Forwarded-For", "203.0.113.10")).body; // own rate limit
    outcomes.set(reference, { status: "failed", gateway_response: "Declined" });
    assert.equal(await status(reference), "failed");
    outcomes.set(reference, {}); // the second card works on the same checkout
    const paid = { reference, status: "success", metadata: { paymentType: "cash_gift" } };
    if (via === "webhook") { await webhook(paid); await webhook(paid); }
    assert.equal(await status(reference), "paid", via);
    outcomes.set(reference, { status: "failed" }); // a late decline never undoes a paid gift
    await webhook(paid);
    const gift = await Gift.findOne({ reference }).lean();
    assert.deepEqual([gift.status, gift.holdReason, gift.verifiedVia], ["paid", "", via]);
  }
  const list = (await as(request(server).get(`/gifts/events/${event._id}`), user)).body;
  assert.deepEqual([list.totalNgn, list.count], [20000, 2]);
});

test("gifts from the other Paystack mode are left out of the couple's and admin totals", async () => {
  const user = await organizer("modes@example.com");
  const { event, token } = await paidEvent(user);
  await withPayout(user);
  await as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: true });
  const { reference } = (await guestGift(token).set("X-Forwarded-For", "203.0.113.11")).body;
  outcomes.set(reference, {});
  assert.equal((await request(server).get(`/gifts/status/${reference}`)).body.status, "paid");
  const { adminReport } = require("../services/giftPayments");
  const before = (await adminReport({})).totals.gifts;
  await Gift.collection.updateOne({ reference }, { $set: { mode: "live" } });
  const list = (await as(request(server).get(`/gifts/events/${event._id}`), user)).body;
  assert.deepEqual([list.totalNgn, list.count, list.gifts.length], [0, 0, 0]);
  assert.equal((await adminReport({})).totals.gifts, before - 1);
});

test("a checkout left open after gifts close: the payment is recorded and held, and admins are told once", async () => {
  const Notification = require("../models/Notification"), email = require("../services/transactionalEmail");
  const admin = await User.create({ email: "money@example.com", password: await bcrypt.hash(PASSWORD, 4), role: "admin", adminRoles: ["super_admin"] });
  const sent = [], send = email.sendTransactionalEmail;
  email.sendTransactionalEmail = async (message) => { sent.push(message); };
  process.env.EMAIL_ADMIN_ADDRESS = "platform-admin@example.com";
  const open = async (label, ip) => {
    const user = await organizer(`${label}@example.com`);
    const { event, token } = await paidEvent(user);
    await withPayout(user);
    await as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: true });
    return { user, event, token, ip, reference: (await guestGift(token).set("X-Forwarded-For", ip)).body.reference };
  };
  try {
    const cases = [
      ["closed-off", /turned off/, 404, ({ user, event }) => as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: false })],
      ["closed-cancelled", /cancelled/, 409, ({ event }) => Workspace.updateOne({ _id: event._id }, { $set: { "lifecycle.status": "cancelled", "lifecycle.cancelledAt": new Date() } })],
      ["closed-deleted", /account was deleted/, 404, ({ user }) => require("../services/accountDeletion").eraseAccount(user._id)],
    ];
    for (const [i, [label, reason, refused, close]] of cases.entries()) {
      const gift = await open(label, `203.0.113.${20 + i}`);
      await close(gift);
      assert.equal((await guestGift(gift.token).set("X-Forwarded-For", gift.ip)).status, refused, `${label}: no new checkout`);
      outcomes.set(gift.reference, {});
      const paid = { reference: gift.reference, status: "success", metadata: { paymentType: "cash_gift" } };
      await webhook(paid); await webhook(paid);
      const saved = await Gift.findOne({ reference: gift.reference }).lean();
      assert.equal(saved.status, "held", label); assert.match(saved.holdReason, reason, label);
      assert.equal(saved.coupleShareKobo, 1000000, "where the money went is kept");
      const alerts = await Notification.find({ userId: admin._id, dedupeKey: new RegExp(gift.reference) }).lean();
      assert.equal(alerts.length, 1, label); assert.match(alerts[0].body, reason);
      const mails = sent.filter((m) => m.html.includes(gift.reference));
      assert.equal(mails.length, 1, label); assert.equal(mails[0].to, "platform-admin@example.com");
      assert.doesNotMatch(JSON.stringify([alerts[0], mails[0]]), /kemi/i, "no guest details in alerts");
    }
    // Paid, but the record is gone: still reported, never dropped.
    const lost = `vowlink-gift-${crypto.randomUUID()}`;
    assert.equal((await webhook({ reference: lost, status: "success", metadata: { paymentType: "cash_gift" } })).status, 200);
    assert.equal(await Notification.countDocuments({ userId: admin._id, dedupeKey: new RegExp(lost) }), 1);
    // The badge count, for admins only.
    const token = jwt.sign({ id: admin._id, email: admin.email, role: "admin" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const badge = await request(server).get("/admin/gifts/held").set("Authorization", `Bearer ${token}`);
    assert.equal(badge.status, 200, JSON.stringify(badge.body));
    assert.equal(badge.body.held, await Gift.countDocuments({ status: "held" }));
    assert.equal((await as(request(server).get("/admin/gifts/held"), await organizer("nosy@example.com"))).status, 403);
  } finally { email.sendTransactionalEmail = send; delete process.env.EMAIL_ADMIN_ADDRESS; }
});

test("unpaid attempts are deleted after 30 days, but only once Paystack confirms nothing was paid", async () => {
  const user = await organizer("cleanup@example.com");
  const { event, token } = await paidEvent(user);
  await withPayout(user);
  await as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: true });
  const service = require("../services/giftPayments");
  const attempt = async (days, outcome, set = {}) => {
    const { reference } = await service.start("event", token, { amount: 10000, guestName: "Kemi", guestEmail: "kemi@example.com" });
    outcomes.set(reference, outcome);
    await Gift.collection.updateOne({ reference }, { $set: { createdAt: new Date(Date.now() - days * 24 * 60 * 60 * 1000), ...set } });
    return reference;
  };
  const abandoned = await attempt(31, { status: "abandoned" });
  const declined = await attempt(31, { status: "failed" }, { status: "failed" });
  const neverOpened = await attempt(31, () => { throw Object.assign(new Error("not found"), { status: 502, code: "TRANSACTION_NOT_FOUND" }); });
  const recent = await attempt(29, { status: "abandoned" });
  const missedWebhook = await attempt(31, {});
  const paystackDown = await attempt(31, () => { throw Object.assign(new Error("down"), { status: 502 }); });
  const live = await attempt(31, { status: "abandoned" }, { mode: "live" });
  const alreadyPaid = await attempt(31, {}, { status: "paid" });
  const result = await service.deleteUnpaidGifts();
  const statusOf = async (reference) => (await Gift.findOne({ reference }).lean())?.status;
  for (const reference of [abandoned, declined, neverOpened]) assert.equal(await statusOf(reference), undefined);
  assert.equal(await statusOf(recent), "pending");
  assert.equal(await statusOf(missedWebhook), "paid", "a paid gift is recorded, not deleted");
  assert.equal(await statusOf(paystackDown), "pending");
  assert.equal(await statusOf(live), "pending", "a live gift cannot be checked with a test key");
  assert.equal(await statusOf(alreadyPaid), "paid");
  assert.deepEqual(result, { checked: 5, deleted: 3, settled: 1, skipped: 1 });
  // Off by default: deleting needs the switch.
  assert.equal(service.startGiftCleanup(), false);
});

test("sixty guests on one venue connection can start a gift before the limit", async () => {
  const send = () => request(server).post("/gifts/event/not-a-guest-link").set("X-Forwarded-For", "203.0.113.99").send({});
  for (let i = 0; i < 60; i += 1) assert.equal((await send()).status, 400);
  assert.equal((await send()).status, 429);
});

test("refunds issued in Paystack mark the gift refunded and take it out of the couple's total", async () => {
  const user = await organizer("refund@example.com");
  const { event, token } = await paidEvent(user);
  await withPayout(user);
  await as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: true });
  const started = await guestGift(token);
  outcomes.set(started.body.reference, {});
  assert.equal((await request(server).get(`/gifts/status/${started.body.reference}`)).body.status, "paid");
  refunds.set(started.body.reference, [{ id: 1, amount: 1076143, status: "processed" }]);
  assert.equal((await webhook({ transaction_reference: started.body.reference, amount: 1076143, status: "processed" }, "refund.processed")).status, 200);
  const gift = await Gift.findOne({ reference: started.body.reference }).lean();
  assert.deepEqual([gift.status, gift.refundedKobo], ["refunded", 1076143]);
  const list = (await as(request(server).get(`/gifts/events/${event._id}`), user)).body;
  assert.deepEqual([list.totalNgn, list.count, list.gifts[0].status], [0, 0, "refunded"]);
});

test("partial refunds come off the couple's total, add up, and are never counted twice", async () => {
  const user = await organizer("partial@example.com");
  const { event, token } = await paidEvent(user);
  await withPayout(user);
  await as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: true });
  const { adminReport } = require("../services/giftPayments");
  const reference = (await guestGift(token).set("X-Forwarded-For", "203.0.113.40")).body.reference;
  outcomes.set(reference, {});
  await request(server).get(`/gifts/status/${reference}`);
  const before = (await adminReport({})).totals;
  const refund = () => webhook({ transaction_reference: reference, amount: "300000", status: "processed" }, "refund.processed");
  const view = async () => { const { totalNgn, count, gifts } = (await as(request(server).get(`/gifts/events/${event._id}`), user)).body; return [totalNgn, count, gifts[0].status, gifts[0].refundedNgn, gifts[0].leftNgn]; };

  // Not listed by Paystack yet, or not finished: nothing changes and Paystack is asked to send it again.
  refunds.set(reference, [{ id: 1, amount: 300000, status: "pending" }]);
  assert.equal((await refund()).status, 500);
  assert.deepEqual(await view(), [10000, 1, "paid", undefined, undefined]);

  refunds.set(reference, [{ id: 1, amount: "300000", status: "processed" }]);
  assert.equal((await refund()).status, 200); assert.equal((await refund()).status, 200); // repeated webhook
  assert.deepEqual(await view(), [7000, 1, "partly_refunded", 3000, 7000]);
  assert.deepEqual((await request(server).get(`/gifts/status/${reference}`)).body, { status: "partly_refunded", giftNgn: 10000, totalNgn: 10761.43, refundedNgn: 3000 });
  const report = await adminReport({});
  assert.deepEqual([before.giftsNgn - report.totals.giftsNgn, before.gifts - report.totals.gifts, report.totals.refundedNgn - before.refundedNgn], [3000, 0, 3000]);
  assert.equal(report.refunded.find((row) => row.reference === reference).status, "partly_refunded");

  refunds.get(reference).push({ id: 2, amount: 200000, status: "processed" }, { id: 3, amount: 999999, status: "failed" });
  await refund();
  assert.deepEqual(await view(), [5000, 1, "partly_refunded", 5000, 5000]);
  // More than the gift but less than the guest paid (fees): nothing left for the couple, still partial.
  refunds.get(reference).push({ id: 4, amount: 550000, status: "processed" });
  await refund();
  assert.deepEqual(await view(), [0, 1, "partly_refunded", 10000, 0]);
  refunds.get(reference).push({ id: 5, amount: 26143, status: "processed" });
  await refund();
  assert.deepEqual((await view()).slice(0, 3), [0, 0, "refunded"]);
  // An older answer arriving late never lowers the refund.
  refunds.set(reference, [{ id: 1, amount: 300000, status: "processed" }]);
  await refund();
  assert.deepEqual((await view()).slice(0, 3), [0, 0, "refunded"]);
});

test("held gifts: an admin approves or closes them, with Paystack checked first and the history kept", async () => {
  const AuditLog = require("../models/AdminAuditLog");
  const staff = async (role) => { const admin = await User.create({ email: `${role}-gifts@example.com`, password: await bcrypt.hash(PASSWORD, 4), role: "admin", adminRoles: [role] });
    const token = jwt.sign({ id: admin._id, email: admin.email, role: "admin" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    return (req) => req.set("Authorization", `Bearer ${token}`); };
  const finance = await staff("finance"), support = await staff("support");
  const user = await organizer("held-review@example.com");
  const { event, token } = await paidEvent(user);
  await withPayout(user);
  const online = (enabled) => as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled });
  const held = async (outcome = {}) => {
    await online(true);
    const { reference } = (await guestGift(token).set("X-Forwarded-For", "203.0.113.41")).body;
    await online(false);
    outcomes.set(reference, outcome);
    await webhook({ reference, status: "success", metadata: { paymentType: "cash_gift" } });
    assert.equal((await Gift.findOne({ reference })).status, "held");
    return reference;
  };
  const resolve = (reference, body, who = finance) => who(request(server).post(`/admin/gifts/${reference}/resolve`)).send(body);
  const total = async () => (await as(request(server).get(`/gifts/events/${event._id}`), user)).body.totalNgn;

  // Who may see it and who may decide.
  const first = await held();
  assert.equal((await support(request(server).get("/admin/gifts/review"))).status, 200);
  assert.equal((await resolve(first, { action: "approve" }, support)).status, 403);
  assert.equal((await as(request(server).get("/admin/gifts/review"), user)).status, 403);
  assert.equal((await as(request(server).post(`/admin/gifts/${first}/resolve`), user).send({ action: "approve" })).status, 403);
  assert.equal((await resolve(first, { action: "pay" })).status, 400);
  assert.equal((await resolve(`vowlink-gift-${crypto.randomUUID()}`, { action: "approve" })).status, 404);
  const listed = (await finance(request(server).get("/admin/gifts/review"))).body;
  const row = listed.held.find((gift) => gift.reference === first);
  assert.deepEqual([row.giftNgn, row.coupleShareNgn, row.ownerEmail], [10000, 10000, "held-review@example.com"]);
  assert.match(row.reason, /turned off/);
  assert.doesNotMatch(JSON.stringify(listed), /kemi/i, "no guest details");

  // Approve: counted once, recorded on the gift and in the audit log.
  assert.equal(await total(), 0);
  const both = await Promise.all([resolve(first, { action: "approve", reason: "Checked with the couple" }), resolve(first, { action: "approve" })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], "two admins at once: one decision");
  assert.equal(await total(), 10000);
  const saved = await Gift.findOne({ reference: first }).lean();
  assert.deepEqual([saved.status, saved.holdReason, saved.resolutions.length, saved.resolutions[0].adminEmail, saved.resolutions[0].action], ["paid", "", 1, "finance-gifts@example.com", "approve"]);
  assert.match(saved.resolutions[0].holdReason, /turned off/);
  assert.equal(await AuditLog.countDocuments({ targetType: "gift", targetId: first, action: "gift.approve" }), 1);
  assert.equal((await resolve(first, { action: "close", reason: "Changed my mind" })).status, 409);

  // Paystack disagrees: it stays held and nothing is recorded as decided.
  const wrong = await held({ fees_split: { paystack: 26143, integration: 150000, subaccount: 900000 } });
  const refused = await resolve(wrong, { action: "approve" });
  assert.deepEqual([refused.status, refused.body.code], [409, "GIFT_NOT_CONFIRMED"]); assert.match(refused.body.message, /couple's share/);
  outcomes.set(wrong, () => { throw Object.assign(new Error("Could not confirm the payment yet."), { status: 502 }); });
  assert.equal((await resolve(wrong, { action: "approve" })).status, 502);
  assert.deepEqual([(await Gift.findOne({ reference: wrong })).status, (await Gift.findOne({ reference: wrong })).resolutions.length], ["held", 0]);

  // Close: a reason is required, and it stays out of totals for good.
  assert.equal((await resolve(wrong, { action: "close" })).status, 400);
  assert.equal((await resolve(wrong, { action: "close", reason: "  " })).status, 400);
  const closed = await resolve(wrong, { action: "close", reason: "Split was wrong, refunding in Paystack" });
  assert.deepEqual([closed.status, closed.body.gift.status, closed.body.gift.history[0].reason, closed.body.gift.history[0].by], [200, "closed", "Split was wrong, refunding in Paystack", "finance-gifts@example.com"]);
  assert.equal(await total(), 10000);
  await webhook({ reference: wrong, status: "success", metadata: { paymentType: "cash_gift" } });
  assert.equal((await Gift.findOne({ reference: wrong })).status, "closed");
  assert.equal((await request(server).get(`/gifts/status/${wrong}`)).body.status, "closed");

  // Partly refunded while held: still needs a decision, and counts only what is left.
  const partial = await held();
  refunds.set(partial, [{ id: 9, amount: 400000, status: "processed" }]);
  await webhook({ transaction_reference: partial, amount: 400000 }, "refund.processed");
  assert.equal((await Gift.findOne({ reference: partial })).status, "held");
  assert.equal((await resolve(partial, { action: "approve" })).body.gift.status, "partly_refunded");
  assert.equal(await total(), 16000);
  const after = (await finance(request(server).get("/admin/gifts/review"))).body;
  assert.deepEqual([first, wrong, partial].every((reference) => after.resolved.some((gift) => gift.reference === reference && gift.history.length === 1)), true);
});

test("turning online gifts off shows the bank details again; a cancelled event takes no gifts", async () => {
  const user = await organizer("toggle@example.com");
  const { event, token } = await paidEvent(user);
  await withPayout(user);
  await as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: true });
  assert.equal((await as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: false })).status, 200);
  assert.equal((await request(server).get(`/public-events/invitations/${token}`)).body.content.gifts.accountNumber, "0123456789");
  assert.equal((await guestGift(token)).status, 404);
  await as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: true });
  await Workspace.updateOne({ _id: event._id }, { $set: { "lifecycle.status": "cancelled", "lifecycle.cancelledAt": new Date() } });
  assert.equal((await guestGift(token)).status, 409);
});

test("original wedding page: online gifts hide the account number and pay the couple's subaccount", async () => {
  const couple = await User.create({ email: "wedding@example.com", password: await bcrypt.hash(PASSWORD, 4), partner1Name: "Ada", partner2Name: "Tobi", tier: "plus",
    registryEnabled: true, registryBankName: "Zenith Bank", registryAccountName: "Ada Okafor", registryAccountNumber: "0123456789", registryNotes: "Thank you" });
  const invitation = await Invitation.create({ userId: couple._id, guestName: "Guest", greeting: "Dear Guest", customMessage: "Join us", slug: `wedding-${crypto.randomUUID().slice(0, 8)}`, allowedGuests: 1 });
  const page = async () => (await request(server).get(`/invitations/slug/${invitation.slug}`)).body.userId;
  assert.equal((await page()).registryAccountNumber, "0123456789");
  assert.equal((await as(request(server).put("/gifts/wedding/online"), couple).send({ enabled: true })).status, 409);
  await withPayout(couple);
  assert.equal((await as(request(server).put("/gifts/wedding/online"), couple).send({ enabled: true })).status, 200);
  const shown = await page();
  assert.equal(shown.registryAccountNumber, undefined); assert.equal(shown.registryOnlineGifts, undefined);
  assert.deepEqual(shown.onlineGifts, { minNgn: 1000, maxNgn: 5000000, feePercent: 5 });
  const started = await request(server).post(`/gifts/wedding/${invitation.slug}`).send({ amount: 50000, guestName: "Kemi", guestEmail: "kemi@example.com" });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal(checkouts.get(started.body.reference).amount, 5250000);
  assert.match(checkouts.get(started.body.reference).callbackUrl, new RegExp(`/invite/${invitation.slug}\\?gift=`));
  outcomes.set(started.body.reference, {});
  await webhook({ reference: started.body.reference, status: "success", metadata: { paymentType: "cash_gift" } });
  const list = (await as(request(server).get("/gifts/wedding"), couple)).body;
  assert.deepEqual([list.totalNgn, list.count, list.online], [50000, 1, true]);
});

test("with the switch off, nothing about online gifts is available and pages keep showing bank details", async () => {
  const user = await organizer("switch@example.com");
  const { event, token } = await paidEvent(user);
  await withPayout(user);
  await as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: true });
  process.env.ONLINE_GIFTS_ENABLED = "false";
  try {
    assert.equal((await request(server).get(`/public-events/invitations/${token}`)).body.content.gifts.accountNumber, "0123456789");
    assert.equal((await guestGift(token)).status, 404);
    assert.equal((await request(server).get("/gifts/quote?amount=10000")).status, 404);
    assert.equal((await as(request(server).post("/gifts/payout-account/check"), user).send({ bankCode: "057", accountNumber: "0123456789" })).status, 404);
  } finally { process.env.ONLINE_GIFTS_ENABLED = "true"; }
});

test("deleting the account removes the payout account and the guests' details, and keeps the money record", async () => {
  const user = await organizer("erase@example.com");
  const { token } = await paidEvent(user);
  await withPayout(user);
  const event = await Workspace.findOne({ ownerUserId: user._id });
  await as(request(server).put(`/gifts/events/${event._id}/online`), user).send({ enabled: true });
  // Started through the service: the guest route's rate limit is spent by the earlier tests.
  const started = { body: await require("../services/giftPayments").start("event", token, { amount: 10000, guestName: "Kemi", guestEmail: "kemi@example.com", message: "Congratulations!" }) };
  outcomes.set(started.body.reference, {});
  await webhook({ reference: started.body.reference, status: "success", metadata: { paymentType: "cash_gift" } });
  assert.equal((await Gift.findOne({ reference: started.body.reference })).status, "paid");

  await require("../services/accountDeletion").eraseAccount(user._id);
  assert.equal(await Payout.countDocuments({ userId: user._id }), 0, "the payout account is removed");
  const kept = await Gift.findOne({ reference: started.body.reference }).lean();
  assert.ok(kept, "the gift record stays for the books");
  assert.deepEqual([kept.guestName, kept.guestEmail, kept.message], ["Deleted account", "deleted@invalid", ""]);
  assert.deepEqual([kept.giftKobo, kept.vowlinkFeeKobo, kept.status], [1000000, 50000, "paid"]);
});
