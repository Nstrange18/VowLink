// Read-only assessment: which legacy (pre-event-plan) paid accounts could receive
// one complimentary event entitlement of the corresponding tier.
//
//   node scripts/assess-legacy-event-credits.cjs [--out=legacy-credits.json]
//
// Reads PAYSTACK_SECRET_KEY and MONGO_URI from the environment (or server/.env).
// It GRANTS NOTHING. It lists successful Paystack account-upgrade payments and runs
// find() queries only; against a remote database it refuses any user that can write.
// Output identifies accounts by internal id and a short hash only: no names,
// emails or phone numbers. Policy and open questions: docs/commercial-policies.md.
require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env"), quiet: true });
const crypto = require("node:crypto");
const fs = require("node:fs");
const mongoose = require("mongoose");
const { assertReadOnlyUser, readOnly, CONNECT_OPTIONS } = require("./lib/readOnlyDb.cjs");

// Proposed mapping, pending business approval: legacy account tier -> event plan tier.
const TIER_MAP = Object.freeze({ free: "free", plus: "plus", pro: "pro" });
const LABEL = { free: "Classic", plus: "Plus", pro: "Pro" };
const RANK = { unpaid: 0, free: 1, plus: 2, pro: 3 };
const tag = (value) => crypto.createHash("sha256").update(String(value)).digest("hex").slice(0, 12);

// Pure classification so it can be tested without a database or Paystack.
function classify({ accountTier, paidTiers, weddingDate, eventPlans, now = new Date() }) {
  const highestPaid = paidTiers.reduce((best, tier) => (RANK[tier] > RANK[best] ? tier : best), "unpaid");
  const base = { accountTier, highestPaidTier: highestPaid === "unpaid" ? null : highestPaid, payments: paidTiers.length,
    weddingDatePassed: weddingDate ? new Date(weddingDate) < now : null, existingEventPlans: eventPlans };
  if (!TIER_MAP[accountTier]) return { ...base, category: "not_paid_tier", candidate: false };
  if (!paidTiers.length) return { ...base, category: "tier_without_payment_evidence", candidate: false,
    note: "Tier was set without a Paystack payment (admin change, test bypass or a payment outside the listed range). Verify manually." };
  if (RANK[highestPaid] < RANK[accountTier]) return { ...base, category: "tier_above_paid", candidate: false,
    note: "Account tier is above the highest tier paid through Paystack. Verify manually." };
  if (eventPlans > 0) return { ...base, category: "already_has_event_plan", candidate: false,
    note: "Already owns an event plan. Decide whether a credit still applies." };
  const proposedTier = TIER_MAP[accountTier];
  return { ...base, category: RANK[highestPaid] > RANK[accountTier] ? "paid_above_account_tier" : "eligible_candidate",
    candidate: true, proposedEventTier: proposedTier, proposedEventPlan: LABEL[proposedTier],
    note: RANK[highestPaid] > RANK[accountTier] ? "Paid for a higher tier than the account holds: check before mapping." : undefined };
}

async function paystackPage(key, page) {
  const query = new URLSearchParams({ status: "success", perPage: "100", page: String(page) });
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

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, "").split("=")));
  const key = String(process.env.PAYSTACK_SECRET_KEY || "").trim();
  if (!/^sk_(test|live)_/.test(key) || !process.env.MONGO_URI) { console.error("Set PAYSTACK_SECRET_KEY and MONGO_URI first."); process.exit(2); }
  const mode = key.startsWith("sk_live_") ? "live" : "test";
  await mongoose.connect(process.env.MONGO_URI, CONNECT_OPTIONS);
  await assertReadOnlyUser(mongoose.connection.db, process.env.MONGO_URI);
  const db = readOnly(mongoose.connection.db);
  const users = db.collection("users"), entitlements = db.collection("evententitlements");

  // Paid account-upgrade tiers per account, from Paystack (the payment evidence).
  const paid = new Map(); let unmatched = 0;
  for (let page = 1; ; page += 1) {
    const body = await paystackPage(key, page);
    const list = body?.data || [];
    for (const tx of list) {
      if (tx.domain && tx.domain !== mode) continue;
      let metadata = tx.metadata;
      if (typeof metadata === "string") { try { metadata = JSON.parse(metadata); } catch { metadata = {}; } }
      if ((metadata?.paymentType || "couple_upgrade") !== "couple_upgrade" || !TIER_MAP[metadata?.tier]) continue;
      let user = null;
      const id = metadata.userId || metadata.coupleId;
      if (id && mongoose.isValidObjectId(id)) user = await users.findOne({ _id: new mongoose.Types.ObjectId(String(id)) }, { projection: { _id: 1 } });
      else if (tx.customer?.email) user = await users.findOne({ email: String(tx.customer.email).toLowerCase() }, { projection: { _id: 1 } });
      if (!user) { unmatched += 1; continue; }
      const tiers = paid.get(String(user._id)) || [];
      tiers.push(metadata.tier); paid.set(String(user._id), tiers);
    }
    if (!list.length || page >= (body?.meta?.pageCount || page)) break;
  }

  const accounts = await users.find({ role: { $ne: "admin" }, tier: { $in: Object.keys(TIER_MAP) } }, { projection: { tier: 1, weddingDate: 1 } }).toArray();
  const results = [];
  for (const account of accounts) {
    const eventPlans = await entitlements.countDocuments({ userId: account._id });
    results.push({ accountId: String(account._id), ref: tag(account._id),
      ...classify({ accountTier: account.tier, paidTiers: paid.get(String(account._id)) || [], weddingDate: account.weddingDate, eventPlans }) });
  }
  const byCategory = results.reduce((counts, row) => ({ ...counts, [row.category]: (counts[row.category] || 0) + 1 }), {});
  const output = JSON.stringify({ mode, grantsNothing: true, mapping: TIER_MAP, accounts: results.length, unmatchedPayments: unmatched, byCategory, results }, null, 2);
  if (args.out) fs.writeFileSync(args.out, output); else console.log(output);
  console.error(`Assessed ${results.length} paid legacy accounts; ${results.filter((row) => row.candidate).length} candidates. Nothing was granted.`);
  await mongoose.disconnect();
}

if (require.main === module) main().catch(async (error) => { console.error("Assessment failed:", error.message); await mongoose.disconnect().catch(() => {}); process.exit(1); });
module.exports = { classify, TIER_MAP };
