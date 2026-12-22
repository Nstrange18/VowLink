const http = require("node:http");
const crypto = require("node:crypto");
const express = require("express");
const request = require("supertest");
const { allowTestServer } = require("./setup.cjs");
jest.mock("../models/User", () => ({ findById: jest.fn(), findOne: jest.fn(), findOneAndUpdate: jest.fn() }));
// In-memory stand-in for the plan payment ledger: unique by reference, like the real index.
const ledger = new Map();
jest.mock("../models/LegacyPlanPurchase", () => ({
  create: jest.fn(async (doc) => { if (ledger.has(doc.reference)) throw Object.assign(new Error("duplicate"), { code: 11000 }); const row = { _id: doc.reference, status: "pending", ...doc }; ledger.set(doc.reference, row); return row; }),
  findOne: jest.fn(({ reference }) => ({ lean: async () => ledger.get(reference) || null })),
  updateOne: jest.fn(async ({ _id }, { $set }) => { Object.assign(ledger.get(_id), $set); }),
}));
jest.mock("../middleware/auth", () => ({ protect: (req, _res, next) => { req.user = { id: "synthetic-owner", email: "owner@example.test" }; next(); } }));
jest.mock("axios", () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock("cloudinary", () => ({ v2: { config: jest.fn() } }));
jest.mock("../utils/email", () => ({}));
const axios = require("axios");
const User = require("../models/User");
const { PLAN_PRICES_NGN, LEGACY_PLAN_PRICES_NGN, PRICING_VERSION, UPGRADE_PRICING_VERSION, PRICING_CUTOVER_AT, quoteSignature, legacyUpgradeAmountNgn, legacyPlanQuote } = require("../utils/planPricing");
const router = require("../routes/authRoutes");
const key = "sk_test_synthetic_pricing_only";
let server, user, originalKey, priorEnv, log;
beforeAll(async () => {
  const app = express(); app.use(express.json()); app.use("/api/auth", router);
  server = http.createServer(app); allowTestServer(server);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
});
beforeEach(() => {
  originalKey = process.env.PAYSTACK_SECRET_KEY; priorEnv = process.env.NODE_ENV;
  process.env.PAYSTACK_SECRET_KEY = key; process.env.NODE_ENV = "production";
  user = { _id: "synthetic-owner", email: "owner@example.test", tier: "plus", save: jest.fn().mockResolvedValue() };
  User.findById.mockReset().mockImplementation(() => { const found = Promise.resolve(user); found.select = () => ({ lean: async () => user }); return found; });
  User.findOne.mockReset().mockResolvedValue(user); axios.get.mockReset(); axios.post.mockReset(); ledger.clear();
  // Plan changes are conditional on the plan the decision was made from.
  User.findOneAndUpdate.mockReset().mockImplementation(async (filter, update) => {
    const matches = typeof filter.tier === "string" ? filter.tier === user.tier : [null, undefined, "unpaid"].includes(user.tier);
    if (!matches) return null; user.tier = update.$set.tier; if (update.$set.planLimitModel) user.planLimitModel = update.$set.planLimitModel; return user;
  });
  log = jest.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  if (originalKey === undefined) delete process.env.PAYSTACK_SECRET_KEY; else process.env.PAYSTACK_SECRET_KEY = originalKey;
  process.env.NODE_ENV = priorEnv; log.mockRestore();
});
afterAll(async () => { await new Promise(resolve => server.close(resolve)); });
const transaction = (tier, amount) => ({ reference: "synthetic-reference", status: "success", domain: "test", amount, currency: "NGN", customer: { email: user.email }, metadata: { paymentType: "couple_upgrade", tier, userId: user._id, pricingVersion: PRICING_VERSION,
  priceSignature: quoteSignature(key, { tier, userId: user._id, email: user.email, reference: "synthetic-reference", amount: PLAN_PRICES_NGN[tier] * 100 }) } });
const verify = async (tier, amount) => {
  axios.get.mockResolvedValue({ data: { status: true, data: transaction(tier, amount) } });
  return request(server).post("/api/auth/upgrade/verify").send({ tier, reference: "synthetic-reference" });
};
const webhook = data => {
  const body = { event: "charge.success", data };
  const signature = crypto.createHmac("sha512", key).update(JSON.stringify(body)).digest("hex");
  return request(server).post("/api/auth/paystack/webhook").set("x-paystack-signature", signature).send(body);
};
test("current plan prices are Pro 5000, Plus 2000, Free/Classic 1500", () => {
  expect(PLAN_PRICES_NGN).toEqual({ free: 1500, plus: 2000, pro: 5000 });
});
test.each([["pro", 500000], ["plus", 200000], ["free", 150000]])("callback accepts correct %s price", async (tier, amount) => {
  expect((await verify(tier, amount)).status).toBe(200); expect(user.tier).toBe(tier === "free" ? "plus" : tier); expect(User.findOneAndUpdate).toHaveBeenCalledTimes(tier === "pro" ? 1 : 0);
});
test.each([300000, 499999, 500001, 475000, 525000, 12000000])("callback rejects incorrect Pro amount %i", async amount => {
  expect((await verify("pro", amount)).status).toBe(400); expect(user.tier).toBe("plus"); expect(User.findOneAndUpdate).not.toHaveBeenCalled();
});
test.each([["pro", 500000], ["plus", 200000], ["free", 150000]])("signed webhook activates %s at its correct price", async (tier, amount) => {
  expect((await webhook(transaction(tier, amount))).status).toBe(200); expect(user.tier).toBe(tier === "free" ? "plus" : tier); expect(User.findOneAndUpdate).toHaveBeenCalledTimes(tier === "pro" ? 1 : 0); expect(axios.get).not.toHaveBeenCalled();
});
test.each([300000, 499999, 500001, 12000000])("signed webhook does not activate incorrect Pro amount %i", async amount => {
  expect((await webhook(transaction("pro", amount))).status).toBe(200); expect(user.tier).toBe("plus"); expect(User.findOneAndUpdate).not.toHaveBeenCalled();
});
test("a plan webhook without the fee split is confirmed with Paystack before it is applied", async () => {
  const total = { ...transaction("pro", 517767) };
  axios.get.mockResolvedValue({ data: { status: true, data: { ...total, requested_amount: 500000, fees: 17767 } } });
  expect((await webhook(total)).status).toBe(200); expect(user.tier).toBe("pro"); expect(axios.get).toHaveBeenCalledTimes(1);
});
test.each([["free", 150000, 2285], ["plus", 200000, 3046], ["pro", 500000, 17767]])("a customer-paid Paystack fee on %s activates by callback and by webhook", async (tier, price, fees) => {
  const full = { ...transaction(tier, price + fees), requested_amount: price, fees };
  axios.get.mockResolvedValue({ data: { status: true, data: full } });
  user.tier = "unpaid";
  expect((await request(server).post("/api/auth/upgrade/verify").send({ tier, reference: full.reference })).status).toBe(200); expect(user.tier).toBe(tier);
  // Each way is tried as a new payment: the ledger applies one reference only once.
  ledger.clear(); user.tier = "unpaid"; await webhook(full); expect(user.tier).toBe(tier);
  // The same payment when the webhook leaves the fee split out.
  ledger.clear(); user.tier = "unpaid"; await webhook(transaction(tier, price + fees)); expect(user.tier).toBe(tier);
});
test("an extra amount the Paystack fee does not explain is refused", async () => {
  const wrong = { ...transaction("pro", 517767), requested_amount: 500000, fees: 100 };
  axios.get.mockResolvedValue({ data: { status: true, data: wrong } });
  expect((await request(server).post("/api/auth/upgrade/verify").send({ tier: "pro", reference: wrong.reference })).status).toBe(400);
  await webhook(wrong); expect(user.tier).toBe("plus"); expect(User.findOneAndUpdate).not.toHaveBeenCalled();
});
test("the gift check returns the gift only", async () => {
  const Gift = require("../models/Gift");
  const find = jest.spyOn(Gift, "findOne").mockResolvedValue(null), create = jest.spyOn(Gift, "create").mockImplementation(async (doc) => doc);
  Object.assign(user, { password: "synthetic-hash", resetPasswordToken: "synthetic-reset" });
  axios.get.mockResolvedValue({ data: { status: true, data: { reference: "gift", status: "success", domain: "test", amount: 500000, currency: "NGN", metadata: { paymentType: "registry_gift", coupleId: user._id } } } });
  const send = () => request(server).post("/api/auth/registry/verify").send({ reference: "gift", coupleId: user._id, guestName: "Guest", amount: 5000 });
  const first = await send(); find.mockResolvedValue({ paymentReference: "gift" }); const again = await send();
  for (const response of [first, again]) {
    expect(response.status).toBe(200); expect(response.body).not.toHaveProperty("couple");
    expect(JSON.stringify(response.body)).not.toMatch(/synthetic-hash|synthetic-reset|owner@example/);
  }
  find.mockRestore(); create.mockRestore();
});
test("historical successful amount is not rewritten and an existing Pro user remains Pro", async () => {
  user.tier = "pro";
  // Old successful purchases are not a second valid price for new purchases.
  const historical = transaction("pro", 12000000);
  const snapshot = JSON.stringify(historical);
  axios.get.mockResolvedValue({ data: { status: true, data: historical } });
  const response = await request(server).post("/api/auth/upgrade/verify").send({ tier: "pro", reference: historical.reference });
  expect(response.status).toBe(400);
  await webhook(historical);
  expect(JSON.stringify(historical)).toBe(snapshot); expect(user.tier).toBe("pro"); expect(User.findOneAndUpdate).not.toHaveBeenCalled();
});

test.each(["free", "plus"])("replaying a valid older %s purchase never downgrades Pro or changes balances", async tier => {
  user.tier = "pro"; user.whatsappCloudExtraSends = 250;
  const data = transaction(tier, LEGACY_PLAN_PRICES_NGN[tier] * 100);
  delete data.metadata.pricingVersion; delete data.metadata.priceSignature;
  data.created_at = new Date(Date.parse(PRICING_CUTOVER_AT) - 1).toISOString();
  axios.get.mockResolvedValue({ data: { status: true, data } });
  expect((await request(server).post("/api/auth/upgrade/verify").send({ tier, reference: data.reference })).status).toBe(200);
  await webhook(data);
  expect(user.tier).toBe("pro"); expect(user.whatsappCloudExtraSends).toBe(250);
  expect((await request(server).post("/api/auth/upgrade/initialize").send({ tier })).status).toBe(409);
  expect(axios.post).not.toHaveBeenCalled();
});

test("public catalog exposes current amounts without credentials", async () => {
  const response = await request(server).get("/api/auth/pricing");
  expect(response.status).toBe(200); expect(response.headers["cache-control"]).toBe("no-store");
  expect(response.body.amounts).toEqual({ free: 150000, plus: 200000, pro: 500000 });
  expect(JSON.stringify(response.body)).not.toContain(key);
});

test.each([["free", 150000], ["plus", 200000], ["pro", 300000]])("honors a previously server-signed %s checkout at its original price", async (tier, amount) => {
  const data = transaction(tier, amount);
  data.metadata.pricingVersion = "2026-11-23";
  data.metadata.priceSignature = quoteSignature(key, { tier, userId: user._id, email: user.email,
    reference: data.reference, amount, pricingVersion: data.metadata.pricingVersion });
  axios.get.mockResolvedValue({ data: { status: true, data } });
  expect((await request(server).post("/api/auth/upgrade/verify").send({ tier, reference: data.reference })).status).toBe(200);
  await webhook(data);
  expect(user.tier).toBe(tier === "free" ? "plus" : tier);
});

test("claiming the previous pricing version without its valid server signature cannot buy Pro for 3000", async () => {
  const data = transaction("pro", 300000);
  data.metadata.pricingVersion = "2026-11-23";
  axios.get.mockResolvedValue({ data: { status: true, data } });
  expect((await request(server).post("/api/auth/upgrade/verify").send({ tier: "pro", reference: data.reference })).status).toBe(400);
  await webhook(data);
  expect(User.findOneAndUpdate).not.toHaveBeenCalled();
});
test.each(["free", "plus", "pro"])("server initializes %s from the authoritative catalog and signs its quote", async tier => {
  user.tier = "unpaid"; user.whatsappCloudExtraSends = 250;
  axios.post.mockImplementation(async (_url, body) => ({ data: { status: true, data: { reference: body.reference, access_code: "synthetic-access", authorization_url: "https://checkout.paystack.com/synthetic-access" } } }));
  const response = await request(server).post("/api/auth/upgrade/initialize").send({ tier });
  expect(response.status).toBe(200);
  const body = axios.post.mock.calls[0][1];
  expect(body).toMatchObject({ amount: PLAN_PRICES_NGN[tier] * 100, currency: "NGN", email: user.email, metadata: { tier, userId: user._id, pricingVersion: PRICING_VERSION } });
  expect(body).not.toHaveProperty("plan"); expect(body).not.toHaveProperty("planCode");
  expect(body.metadata.priceSignature).toBe(quoteSignature(key, { tier, userId: user._id, email: user.email, reference: body.reference, amount: body.amount }));
  expect(response.body).toMatchObject({ amount: body.amount, currency: "NGN", accessCode: "synthetic-access" });
  expect(User.findOneAndUpdate).not.toHaveBeenCalled(); expect(user.whatsappCloudExtraSends).toBe(250);
});
test.each(["USD", "EUR", "GBP", "GHS", "KES", "ZAR", "CAD", "AUD", "XYZ"])("rejects unsupported charge currency %s before provider initialization", async currency => {
  expect((await request(server).post("/api/auth/upgrade/initialize").send({ tier: "pro", currency })).status).toBe(400); expect(axios.post).not.toHaveBeenCalled();
});
test.each([{ amount: 1 }, { price: 1 }, { userId: "foreign" }, { workspaceId: "foreign-event" }, { metadata: { tier: "pro" } }])("rejects injected price/ownership claims %j", async extra => {
  expect((await request(server).post("/api/auth/upgrade/initialize").send({ tier: "pro", ...extra })).status).toBe(400); expect(axios.post).not.toHaveBeenCalled();
});
test("provider failure and duplicate purchase preserve entitlements and credits", async () => {
  user.whatsappCloudExtraSends = 250; axios.post.mockRejectedValue(new Error("Synthetic provider failure"));
  expect((await request(server).post("/api/auth/upgrade/initialize").send({ tier: "pro" })).status).toBe(502);
  expect(user.tier).toBe("plus"); expect(user.whatsappCloudExtraSends).toBe(250); expect(User.findOneAndUpdate).not.toHaveBeenCalled();
  expect((await request(server).post("/api/auth/upgrade/initialize").send({ tier: "plus" })).status).toBe(409);
});
test.each(["free", "plus", "pro"])("rejects one-kobo under/overpayment for %s in callback and webhook", async tier => {
  for (const offset of [-1, 1]) { expect((await verify(tier, PLAN_PRICES_NGN[tier] * 100 + offset)).status).toBe(400); await webhook(transaction(tier, PLAN_PRICES_NGN[tier] * 100 + offset)); }
  expect(User.findOneAndUpdate).not.toHaveBeenCalled();
});
test.each(["USD", "EUR", "GBP", "GHS", "KES", "ZAR", "CAD", "AUD", "XYZ"])("callback and webhook reject %s even with a valid quote", async currency => {
  const data = { ...transaction("pro", 500000), currency }; axios.get.mockResolvedValue({ data: { status: true, data } });
  expect((await request(server).post("/api/auth/upgrade/verify").send({ tier: "pro", reference: data.reference })).status).toBe(400);
  await webhook(data); expect(User.findOneAndUpdate).not.toHaveBeenCalled();
});
test.each(["owner", "signature", "version", "mode", "status"])("callback and webhook reject tampered %s", async field => {
  const data = transaction("pro", 500000);
  if (field === "owner") data.metadata.userId = "foreign";
  if (field === "signature") data.metadata.priceSignature = "a".repeat(64);
  if (field === "version") data.metadata.pricingVersion = "forged";
  if (field === "mode") data.domain = "live";
  if (field === "status") data.status = "failed";
  axios.get.mockResolvedValue({ data: { status: true, data } });
  expect((await request(server).post("/api/auth/upgrade/verify").send({ tier: "pro", reference: data.reference })).status).toBe(400);
  await webhook(data); expect(User.findOneAndUpdate).not.toHaveBeenCalled();
});
test.each(["free", "plus", "pro"])("honors pre-change %s checkouts at their exact original amount, rejecting post-cutover legacy prices", async tier => {
  const data = transaction(tier, LEGACY_PLAN_PRICES_NGN[tier] * 100);
  delete data.metadata.pricingVersion; delete data.metadata.priceSignature;
  data.created_at = new Date(Date.parse(PRICING_CUTOVER_AT) - 1).toISOString();
  const snapshot = JSON.stringify(data);
  axios.get.mockResolvedValue({ data: { status: true, data } });
  expect((await request(server).post("/api/auth/upgrade/verify").send({ tier, reference: data.reference })).status).toBe(200);
  await webhook(data); expect(JSON.stringify(data)).toBe(snapshot);
  User.findOneAndUpdate.mockClear(); ledger.clear(); data.created_at = PRICING_CUTOVER_AT;
  expect((await request(server).post("/api/auth/upgrade/verify").send({ tier, reference: data.reference })).status).toBe(400);
  await webhook(data); expect(User.findOneAndUpdate).not.toHaveBeenCalled();
});

// Paystack can pass its fee to the customer: amount = price + fee, requested_amount = price.
const fee = (kobo) => Math.ceil(kobo / 0.985) - kobo;
const withFee = (tier, overrides = {}) => { const price = PLAN_PRICES_NGN[tier] * 100;
  return { ...transaction(tier, price + fee(price)), requested_amount: price, fees: fee(price), ...overrides }; };
test.each(["free", "plus", "pro"])("customer-paid Paystack fee activates %s through callback, webhook and repeats, once per tier", async tier => {
  user.tier = "unpaid";
  axios.get.mockResolvedValue({ data: { status: true, data: withFee(tier) } });
  expect((await request(server).post("/api/auth/upgrade/verify").send({ tier, reference: "synthetic-reference" })).status).toBe(200);
  expect(user.tier).toBe(tier);
  expect((await webhook(withFee(tier))).status).toBe(200);
  expect((await webhook(withFee(tier))).status).toBe(200);
  expect(user.tier).toBe(tier);
});
test("real Paystack test numbers for Classic are accepted (152285 paid, 150000 requested, 2285 fee)", async () => {
  user.tier = "unpaid";
  axios.get.mockResolvedValue({ data: { status: true, data: { ...transaction("free", 152285), requested_amount: 150000, fees: 2285 } } });
  expect((await request(server).post("/api/auth/upgrade/verify").send({ tier: "free", reference: "synthetic-reference" })).status).toBe(200);
  expect(user.tier).toBe("free");
});
test("a first plan bought after unified limits launch counts people; earlier plans and upgrades keep links (D3)", async () => {
  const prior = process.env.UNIFIED_PLAN_LIMITS_FROM;
  try {
    delete process.env.UNIFIED_PLAN_LIMITS_FROM;
    user.tier = "unpaid"; delete user.planLimitModel;
    expect((await webhook({ ...transaction("free", 150000), paid_at: "2027-02-01T10:00:00Z" })).status).toBe(200);
    expect(user.tier).toBe("free"); expect(user.planLimitModel).toBeUndefined();
    ledger.clear();
    process.env.UNIFIED_PLAN_LIMITS_FROM = "2027-01-01T00:00:00Z";
    user.tier = "unpaid";
    expect((await webhook({ ...transaction("free", 150000), paid_at: "2026-12-30T10:00:00Z" })).status).toBe(200);
    expect(user.planLimitModel).toBeUndefined();
    ledger.clear(); user.tier = "unpaid";
    expect((await webhook({ ...transaction("free", 150000), paid_at: "2027-01-02T10:00:00Z" })).status).toBe(200);
    expect(user.tier).toBe("free"); expect(user.planLimitModel).toBe("people");
  } finally { if (prior === undefined) delete process.env.UNIFIED_PLAN_LIMITS_FROM; else process.env.UNIFIED_PLAN_LIMITS_FROM = prior; delete user.planLimitModel; }
});
test("business-paid fee (requested_amount equals amount) still activates", async () => {
  user.tier = "unpaid";
  expect((await webhook({ ...transaction("pro", 500000), requested_amount: 500000, fees: 8500 })).status).toBe(200);
  expect(user.tier).toBe("pro");
});
test.each([
  ["underpaid requested amount", { requested_amount: 499000 }],
  ["requested above the amount paid", { amount: 500000, requested_amount: 510000, fees: 0 }],
  ["excess not explained by the fee", { fees: 100 }],
  ["missing fee", { fees: undefined }],
  ["fee larger than any Paystack fee", { amount: 600000, fees: 100000 }],
  ["fee details missing", { requested_amount: undefined, fees: undefined }],
  ["non-integer requested amount", { requested_amount: "500000" }],
  ["failed status", { status: "failed" }],
])("Pro with %s never activates in callback or webhook", async (_label, overrides) => {
  const data = withFee("pro", overrides);
  axios.get.mockResolvedValue({ data: { status: true, data } });
  expect((await request(server).post("/api/auth/upgrade/verify").send({ tier: "pro", reference: "synthetic-reference" })).status).toBe(400);
  await webhook(data);
  expect(user.tier).toBe("plus"); expect(User.findOneAndUpdate).not.toHaveBeenCalled();
});

// Original wedding upgrades pay only the difference (approved 18 Dec 2026).
const upgradeTx = (fromTier, tier, { amount = legacyUpgradeAmountNgn(fromTier, tier) * 100, reference = `synthetic-upgrade-${fromTier}-${tier}` } = {}) => ({
  reference, status: "success", domain: "test", amount, currency: "NGN", customer: { email: user.email },
  metadata: { paymentType: "couple_upgrade", tier, userId: user._id, pricingVersion: UPGRADE_PRICING_VERSION, kind: "upgrade", fromTier,
    priceSignature: quoteSignature(key, { tier, userId: user._id, email: user.email, reference, amount: legacyUpgradeAmountNgn(fromTier, tier) * 100, pricingVersion: UPGRADE_PRICING_VERSION, fromTier }) } });
const verifyTx = (data) => { axios.get.mockResolvedValue({ data: { status: true, data } }); return request(server).post("/api/auth/upgrade/verify").send({ tier: data.metadata.tier, reference: data.reference }); };
test("upgrade differences are Classic to Plus 500, Classic to Pro 3,500, Plus to Pro 3,000; no downgrades or repeats", () => {
  expect(legacyUpgradeAmountNgn("free", "plus")).toBe(500); expect(legacyUpgradeAmountNgn("free", "pro")).toBe(3500); expect(legacyUpgradeAmountNgn("plus", "pro")).toBe(3000);
  expect(legacyUpgradeAmountNgn("pro", "plus")).toBeNull(); expect(legacyUpgradeAmountNgn("plus", "plus")).toBeNull();
  expect(legacyPlanQuote("unpaid", "plus")).toMatchObject({ kind: "first", amountNgn: 2000 });
  expect(legacyPlanQuote("pro", "pro")).toBeNull();
});
test.each([["free", "plus", 50000], ["free", "pro", 350000], ["plus", "pro", 300000]])("an original %s wedding upgrades to %s for the difference, signed with the plan it upgrades from", async (fromTier, tier, amount) => {
  user.tier = fromTier;
  axios.post.mockImplementation(async (_url, body) => ({ data: { status: true, data: { reference: body.reference, access_code: "synthetic-access", authorization_url: "https://checkout.paystack.com/synthetic-access" } } }));
  const response = await request(server).post("/api/auth/upgrade/initialize").send({ tier });
  expect(response.status).toBe(200);
  const body = axios.post.mock.calls[0][1];
  expect(body.amount).toBe(amount); expect(response.body).toMatchObject({ amount, kind: "upgrade", fromTier });
  expect(body.metadata).toMatchObject({ tier, kind: "upgrade", fromTier, pricingVersion: UPGRADE_PRICING_VERSION });
  expect(body.metadata.priceSignature).toBe(quoteSignature(key, { tier, userId: user._id, email: user.email, reference: body.reference, amount, pricingVersion: UPGRADE_PRICING_VERSION, fromTier }));
  expect((await verifyTx(upgradeTx(fromTier, tier))).status).toBe(200);
  expect(user.tier).toBe(tier);
  expect(ledger.get(`synthetic-upgrade-${fromTier}-${tier}`)).toMatchObject({ kind: "upgrade", fromTier, tier, tierBefore: fromTier, tierAfter: tier, status: "applied", amountKobo: amount, verifiedVia: "verify" });
});
test("the quote endpoint shows each plan's price for this account", async () => {
  user.tier = "free";
  const response = await request(server).get("/api/auth/upgrade/quote");
  expect(response.body.quotes).toMatchObject({ free: null, plus: { kind: "upgrade", amountNgn: 500 }, pro: { kind: "upgrade", amountNgn: 3500 } });
});
test("a difference payment cannot be stretched: wrong amount, forged base plan or a different target are refused", async () => {
  user.tier = "free";
  expect((await verifyTx(upgradeTx("free", "pro", { amount: 300000 }))).status).toBe(400);
  const forged = upgradeTx("plus", "pro"); // signed for Plus -> Pro (3,000) ...
  forged.metadata.fromTier = "free"; // ... but claiming to upgrade from Classic
  expect((await verifyTx(forged)).status).toBe(400);
  const retarget = upgradeTx("free", "plus"); retarget.metadata.tier = "pro";
  axios.get.mockResolvedValue({ data: { status: true, data: retarget } });
  expect((await request(server).post("/api/auth/upgrade/verify").send({ tier: "pro", reference: retarget.reference })).status).toBe(400);
  expect(user.tier).toBe("free"); expect(User.findOneAndUpdate).not.toHaveBeenCalled();
});
test("a difference payment never grants a plan the account does not already build on", async () => {
  user.tier = "unpaid"; // Classic -> Plus difference (500) without owning Classic
  expect((await verifyTx(upgradeTx("free", "plus"))).status).toBe(200);
  expect(user.tier).toBe("unpaid");
  expect(ledger.get("synthetic-upgrade-free-plus")).toMatchObject({ status: "needs_review", reviewReason: "base_plan_not_held", tierAfter: "unpaid" });
});
test("verify and webhook for the same upgrade apply it once; the recorded outcome is returned on repeats", async () => {
  user.tier = "plus";
  const data = upgradeTx("plus", "pro");
  expect((await verifyTx(data)).status).toBe(200);
  expect((await webhook(data)).status).toBe(200);
  expect((await verifyTx(data)).body.outcome).toBe("already_recorded");
  expect(user.tier).toBe("pro"); expect(User.findOneAndUpdate).toHaveBeenCalledTimes(1);
});
test("an upgrade paid after the plan already rose is flagged for a person to review, never refunded or re-granted automatically", async () => {
  user.tier = "pro";
  expect((await verifyTx(upgradeTx("free", "plus"))).status).toBe(200);
  expect(user.tier).toBe("pro");
  expect(ledger.get("synthetic-upgrade-free-plus")).toMatchObject({ status: "needs_review", reviewReason: "already_held" });
});
test("an older full-price checkout started before the change still activates once at its signed price", async () => {
  user.tier = "free";
  expect((await verify("pro", 500000)).status).toBe(200);
  expect(user.tier).toBe("pro");
  expect(ledger.get("synthetic-reference")).toMatchObject({ kind: "first", status: "applied", tierBefore: "free", tierAfter: "pro" });
});
