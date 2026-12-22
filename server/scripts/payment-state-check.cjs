// Read-only deployment and payment-state checker for staging (or local) verification.
//
//   Deployment:  node scripts/payment-state-check.cjs --api=https://vowlink-api-staging.onrender.com
//   One payment: node scripts/payment-state-check.cjs --reference=<paystack reference>
//   Both:        node scripts/payment-state-check.cjs --api=... --reference=...
//
// --api only calls public GET endpoints. --reference reads the transaction from Paystack
// (GET verify) with a TEST key and runs find() queries through a read-only handle; it refuses
// live keys and, for a remote database, any database user that can write. It never activates,
// refunds or edits anything. Output uses a short hash of the reference and internal ids only.
require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env"), quiet: true });
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const { splitCharge } = require("../utils/paystackAmount");
const { PLAN_PRICES_NGN } = require("../utils/planPricing");
const { assertReadOnlyUser, readOnly, CONNECT_OPTIONS } = require("./lib/readOnlyDb.cjs");

const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, "").split(/=(.*)/s).slice(0, 2)));
const tag = (reference) => crypto.createHash("sha256").update(String(reference)).digest("hex").slice(0, 12);
const getJson = async (url, headers = {}) => {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  const text = await response.text();
  try { return { status: response.status, body: JSON.parse(text) }; } catch { return { status: response.status, body: text.slice(0, 200) }; }
};

async function checkDeployment(api) {
  const base = api.replace(/\/+$/, "");
  if (!/^https?:\/\//.test(base)) throw new Error("--api must be an http(s) URL.");
  const root = await getJson(`${base}/`);
  const pricing = await getJson(`${base}/api/auth/pricing`);
  const prices = pricing.body?.prices || {};
  const pricesOk = ["free", "plus", "pro"].every((tier) => prices[tier] === PLAN_PRICES_NGN[tier]);
  return {
    apiReachable: root.status === 200,
    release: pricing.body?.release || null,
    pricingVersion: pricing.body?.version || null,
    prices,
    pricesMatchApproved: pricesOk,
    checkoutConfigured: pricing.body?.checkoutConfigured === true,
  };
}

async function checkReference(reference) {
  const key = String(process.env.PAYSTACK_SECRET_KEY || "").trim();
  if (!key.startsWith("sk_test_")) throw new Error("Use a Paystack TEST secret key (sk_test_) for this checker.");
  if (!process.env.MONGO_URI) throw new Error("Set MONGO_URI (the staging or local database).");
  const paystack = await getJson(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, { Authorization: `Bearer ${key}` });
  const tx = paystack.body?.data;
  if (paystack.status !== 200 || !tx) throw new Error(`Paystack verify returned ${paystack.status}.`);
  if (typeof tx.metadata === "string") { try { tx.metadata = JSON.parse(tx.metadata); } catch { tx.metadata = {}; } }
  const charge = splitCharge(tx);
  const type = tx.metadata?.paymentType || "couple_upgrade";
  const result = { ref: tag(reference), type, paystack: { status: tx.status, mode: tx.domain, currency: tx.currency, amountKobo: tx.amount,
    requestedKobo: tx.requested_amount ?? null, feesKobo: tx.fees ?? null, feePaidBy: charge.feePaidBy || "unknown", chargeCheck: charge.status } };

  await mongoose.connect(process.env.MONGO_URI, CONNECT_OPTIONS);
  try {
    await assertReadOnlyUser(mongoose.connection.db, process.env.MONGO_URI);
    const db = readOnly(mongoose.connection.db);
    if (type === "event_activation") {
      const purchase = await db.collection("eventpurchases").findOne({ reference }, { projection: { status: 1, tier: 1, amountKobo: 1, paidAmountKobo: 1,
        customerFeeKobo: 1, activatedVia: 1, failureReason: 1, workspaceId: 1 } });
      const entitlements = purchase ? await db.collection("evententitlements").countDocuments({ workspaceId: purchase.workspaceId }) : 0;
      result.vowlink = purchase ? { purchaseStatus: purchase.status, tier: purchase.tier, priceKobo: purchase.amountKobo, paidAmountKobo: purchase.paidAmountKobo ?? null,
        customerFeeKobo: purchase.customerFeeKobo ?? null, activatedVia: purchase.activatedVia || null, failureReason: purchase.failureReason || "",
        workspaceId: String(purchase.workspaceId), entitlementsForEvent: entitlements } : { purchaseStatus: "not found" };
      result.verdict = !purchase ? "NO PURCHASE RECORD" : purchase.status === "success" && entitlements === 1 ? "OK: activated once"
        : tx.status === "success" ? "NEEDS REVIEW: paid but not activated" : `Not paid (${tx.status})`;
    } else if (type === "registry_gift") {
      const gift = await db.collection("gifts").findOne({ paymentReference: reference }, { projection: { amount: 1 } });
      const count = await db.collection("gifts").countDocuments({ paymentReference: reference });
      result.vowlink = gift ? { giftRecords: count, recordedNgn: gift.amount, expectedNgn: charge.status !== "invalid" ? charge.baseKobo / 100 : null } : { giftRecords: 0 };
      result.verdict = gift && count === 1 && gift.amount * 100 === charge.baseKobo ? "OK: recorded once, fee excluded" : gift ? "NEEDS REVIEW" : "NOT RECORDED";
    } else if (type === "whatsapp_send_pack") {
      const count = await db.collection("whatsappsendpackpurchases").countDocuments({ reference });
      result.vowlink = { packPurchases: count };
      result.verdict = count === 1 ? "OK: applied once" : count === 0 ? "NOT APPLIED" : "NEEDS REVIEW: applied more than once";
    } else {
      const id = tx.metadata?.userId;
      const user = id && mongoose.isValidObjectId(id) ? await db.collection("users").findOne({ _id: new mongoose.Types.ObjectId(String(id)) }, { projection: { tier: 1 } }) : null;
      const rank = { unpaid: 0, free: 1, plus: 2, pro: 3 };
      result.vowlink = user ? { accountId: String(user._id), accountTier: user.tier || "unpaid", paidTier: tx.metadata?.tier } : { account: "not found" };
      result.verdict = user && (rank[user.tier] || 0) >= (rank[tx.metadata?.tier] || 99) ? "OK: account at or above paid tier" : "NEEDS REVIEW";
    }
  } finally { await mongoose.disconnect(); }
  return result;
}

(async () => {
  if (!args.api && !args.reference) { console.error("Pass --api=<url> and/or --reference=<paystack reference>."); process.exit(2); }
  const output = {};
  if (args.api) output.deployment = await checkDeployment(args.api);
  if (args.reference) output.payment = await checkReference(args.reference);
  console.log(JSON.stringify(output, null, 2));
})().catch((error) => { console.error("Check failed:", error.message); process.exit(1); });
