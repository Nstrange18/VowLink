// Read-only audit: successful Paystack payments that may not have activated what was bought.
//
//   node scripts/audit-paystack-activations.cjs --from=2026-11-01 [--to=2026-12-31] [--out=audit.json]
//
// Reads PAYSTACK_SECRET_KEY and MONGO_URI from the environment (or server/.env).
// It only lists Paystack transactions and runs find() queries. It never writes to
// the database, never calls Paystack refund/charge endpoints, and never activates,
// refunds or edits anyone. Output identifies cases by a short hash of the payment
// reference and by internal record ids only: no names, emails or phone numbers.
// Against a remote database it refuses to run unless the database user is read-only.
require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env"), quiet: true });
const crypto = require("node:crypto");
const fs = require("node:fs");
const mongoose = require("mongoose");
const { PLAN_PRICES_NGN, LEGACY_PLAN_PRICES_NGN, PRICING_VERSION } = require("../utils/planPricing");
const { splitCharge } = require("../utils/paystackAmount");
const { isLocalMongoUri } = require("../utils/runtimeSafety");

const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, "").split("=")));
const key = String(process.env.PAYSTACK_SECRET_KEY || "").trim();
if (!/^sk_(test|live)_/.test(key) || !process.env.MONGO_URI) {
  console.error("Set PAYSTACK_SECRET_KEY and MONGO_URI first."); process.exit(2);
}
const mode = key.startsWith("sk_live_") ? "live" : "test";
const tag = (reference) => crypto.createHash("sha256").update(String(reference)).digest("hex").slice(0, 12);
const rank = { unpaid: 0, free: 1, plus: 2, pro: 3 };
const PREVIOUS = { "2026-11-23": { free: 1500, plus: 2000, pro: 3000 }, [PRICING_VERSION]: PLAN_PRICES_NGN };

async function paystackPage(page) {
  const query = new URLSearchParams({ status: "success", perPage: "100", page: String(page) });
  if (args.from) query.set("from", new Date(args.from).toISOString());
  if (args.to) query.set("to", new Date(args.to).toISOString());
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(`https://api.paystack.co/transaction?${query}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error(`Paystack list returned ${response.status}`);
      return await response.json();
    } catch (error) {
      if (attempt === 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
}

// Refuse to audit a remote database with a user that can write. Locally (no auth) it is allowed.
async function assertReadOnlyUser(db) {
  if (isLocalMongoUri(process.env.MONGO_URI)) return;
  const status = await db.admin().command({ connectionStatus: 1, showPrivileges: true });
  const users = status.authInfo?.authenticatedUsers || [];
  const writes = new Set(["insert", "update", "remove", "dropCollection", "createIndex", "dropDatabase", "createCollection"]);
  const canWrite = (status.authInfo?.authenticatedUserPrivileges || []).some((privilege) => (privilege.actions || []).some((action) => writes.has(action)));
  if (!users.length || canWrite) {
    throw new Error("Use a dedicated read-only database user (role: read on the VowLink database). This user can write, or is not authenticated.");
  }
}
// Only read operations are reachable from the audit code.
const READS = new Set(["find", "findOne", "countDocuments", "estimatedDocumentCount", "aggregate", "distinct"]);
const readOnly = (db) => ({ collection: (name) => new Proxy(db.collection(name), {
  get(target, prop) {
    if (typeof target[prop] === "function" && !READS.has(prop)) throw new Error(`Write-capable operation ${String(prop)} is not allowed in the audit.`);
    if (prop === "aggregate") return (pipeline, options) => {
      if (pipeline.some((stage) => "$out" in stage || "$merge" in stage)) throw new Error("Aggregation output stages are not allowed in the audit.");
      return target.aggregate(pipeline, options);
    };
    return typeof target[prop] === "function" ? target[prop].bind(target) : target[prop];
  } }) });
// Paystack's list endpoint can return metadata as a JSON string.
const normalize = (tx) => {
  if (typeof tx.metadata === "string") { try { tx.metadata = JSON.parse(tx.metadata); } catch { tx.metadata = {}; } }
  if (!tx.metadata || typeof tx.metadata !== "object") tx.metadata = {};
  return tx;
};

async function main() {
  await mongoose.connect(process.env.MONGO_URI, { readPreference: "secondaryPreferred", serverSelectionTimeoutMS: 15000, autoIndex: false, autoCreate: false });
  await assertReadOnlyUser(mongoose.connection.db);
  const db = readOnly(mongoose.connection.db);
  const users = db.collection("users"), eventPurchases = db.collection("eventpurchases"), entitlements = db.collection("evententitlements");
  const gifts = db.collection("gifts"), packs = db.collection("whatsappsendpackpurchases");
  const findUser = async (tx) => {
    const id = tx.metadata?.userId || tx.metadata?.coupleId;
    if (id && mongoose.isValidObjectId(id)) return users.findOne({ _id: new mongoose.Types.ObjectId(String(id)) }, { projection: { tier: 1 } });
    const email = String(tx.customer?.email || "").toLowerCase();
    return email ? users.findOne({ email }, { projection: { tier: 1 } }) : null;
  };

  const summary = { mode, checked: 0, byType: {}, suspected: [] };
  const flag = (tx, type, reason, extra = {}) => {
    const charge = splitCharge(tx);
    summary.suspected.push({ ref: tag(tx.reference), type, reason, paidAt: tx.paid_at || tx.paidAt || tx.created_at,
      amountKobo: tx.amount, requestedKobo: tx.requested_amount ?? null, feesKobo: tx.fees ?? null,
      customerPaidFee: charge.status === "ok" && charge.feePaidBy === "customer", ...extra });
  };

  for (let page = 1; ; page += 1) {
    const body = await paystackPage(page);
    const list = body?.data || [];
    for (const raw of list) {
      const tx = normalize(raw);
      if (tx.domain && tx.domain !== mode) continue;
      summary.checked += 1;
      const type = tx.metadata?.paymentType || "couple_upgrade";
      summary.byType[type] = (summary.byType[type] || 0) + 1;
      const charge = splitCharge(tx);
      if (type === "couple_upgrade") {
        const tier = tx.metadata?.tier;
        if (!Object.hasOwn(PLAN_PRICES_NGN, tier)) { flag(tx, type, "Unknown tier in metadata"); continue; }
        const prices = PREVIOUS[tx.metadata?.pricingVersion] || LEGACY_PLAN_PRICES_NGN;
        const priceMatches = charge.status !== "invalid" && charge.baseKobo === prices[tier] * 100;
        const user = await findUser(tx);
        if (!user) { flag(tx, type, "No matching account found", { tier }); continue; }
        if ((rank[user.tier] || 0) < rank[tier]) {
          flag(tx, type, priceMatches ? "Paid, but account is below the purchased tier" : "Paid, account below tier, and amount does not match a known price",
            { tier, accountTier: user.tier || "unpaid", accountId: String(user._id), wouldPassFeeAwareCheck: priceMatches });
        }
      } else if (type === "event_activation") {
        const purchase = await eventPurchases.findOne({ reference: tx.reference }, { projection: { status: 1, workspaceId: 1, tier: 1, failureReason: 1 } });
        const active = purchase && await entitlements.findOne({ workspaceId: purchase.workspaceId }, { projection: { _id: 1 } });
        if (!purchase) flag(tx, type, "No matching event purchase");
        else if (purchase.status !== "success") {
          // Paystack took the money but this payment did not activate anything.
          const reason = purchase.status === "duplicate" ? "Second payment for an already active event"
            : active ? `Payment not applied (purchase status: ${purchase.status}); event was activated by another payment`
            : `Event not activated (purchase status: ${purchase.status})`;
          flag(tx, type, reason, { tier: purchase.tier, purchaseId: String(purchase._id), workspaceId: String(purchase.workspaceId), providerReason: purchase.failureReason || "" });
        }
      } else if (type === "registry_gift") {
        const gift = await gifts.findOne({ paymentReference: tx.reference }, { projection: { amount: 1 } });
        if (!gift) flag(tx, type, "Gift payment not recorded");
        else if (charge.status === "ok" && charge.feePaidBy === "customer" && gift.amount * 100 === tx.amount) {
          flag(tx, type, "Gift recorded including the customer-paid fee", { giftId: String(gift._id) });
        }
      } else if (type === "whatsapp_send_pack") {
        if (!await packs.findOne({ reference: tx.reference }, { projection: { _id: 1 } })) flag(tx, type, "Send pack not applied");
      }
    }
    const meta = body?.meta || {};
    if (!list.length || page >= (meta.pageCount || page)) break;
  }

  const output = JSON.stringify(summary, null, 2);
  if (args.out) fs.writeFileSync(args.out, output); else console.log(output);
  console.error(`Checked ${summary.checked} successful ${mode} payments; ${summary.suspected.length} need review.`);
  await mongoose.disconnect();
}
main().catch(async (error) => { console.error("Audit failed:", error.message); await mongoose.disconnect().catch(() => {}); process.exit(1); });
