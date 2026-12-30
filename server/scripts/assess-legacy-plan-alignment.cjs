// Read-only assessment for moving original wedding accounts onto the per-event plans
// (Classic 20 people, Plus 100, Pro 500), and for the WhatsApp credit split.
//
//   node scripts/assess-legacy-plan-alignment.cjs [--out=alignment.json]
//
// Reads MONGO_URI from the environment (or server/.env). It CHANGES NOTHING: find(),
// countDocuments() and aggregate() only, and against a remote database it refuses any
// user that can write. Accounts appear as an internal id and a short hash: no names,
// emails or phone numbers. Findings and proposals: docs/wedding-plan-alignment.md.
require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env"), quiet: true });
const crypto = require("node:crypto");
const fs = require("node:fs");
const mongoose = require("mongoose");
const { assertReadOnlyUser, readOnly, CONNECT_OPTIONS } = require("./lib/readOnlyDb.cjs");

const PEOPLE = Object.freeze({ free: 20, plus: 100, pro: 500 });
// What the original wedding plans enforce today (routes/invitationRoutes.js, routes/rsvpRoutes.js).
const ORIGINAL = Object.freeze({ free: { links: 1, rsvps: 20 }, plus: { links: 100, rsvps: 100 }, pro: { links: 500, rsvps: 500 } });
const tag = (value) => crypto.createHash("sha256").update(String(value)).digest("hex").slice(0, 12);

// Pure classification so it can be tested without a database.
function classify({ tier, links, people, responded, attendingPeople, historicalEventSends = 0, complimentaryRemaining = 0 }) {
  if (!PEOPLE[tier]) return { category: "no_paid_plan", fitsUnified: null };
  const limit = PEOPLE[tier];
  const base = { tier, unifiedPeopleLimit: limit, original: ORIGINAL[tier], links, people, responded, attendingPeople,
    whatsapp: { complimentaryRemaining, historicalEventSendsOnWeddingCounter: historicalEventSends } };
  if (people <= limit) return { ...base, category: "fits_unified", fitsUnified: true };
  // More people invited than the per-event plan allows: moving this wedding would take
  // something away, so it needs the "keep what you have" compatibility rule.
  return { ...base, category: "exceeds_unified", fitsUnified: false, overBy: people - limit,
    nextPlanThatFits: Object.keys(PEOPLE).find((key) => PEOPLE[key] >= people) || null };
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, "").split("=")));
  if (!process.env.MONGO_URI) { console.error("Set MONGO_URI first."); process.exit(2); }
  await mongoose.connect(process.env.MONGO_URI, CONNECT_OPTIONS);
  await assertReadOnlyUser(mongoose.connection.db, process.env.MONGO_URI);
  const db = readOnly(mongoose.connection.db);
  const users = db.collection("users"), invitations = db.collection("invitations"), rsvps = db.collection("rsvps"), sends = db.collection("whatsappeventsends");
  const accounts = await users.find({ accountMode: { $ne: "events" }, role: { $ne: "admin" } },
    { projection: { tier: 1, whatsappCloudIncludedSends: 1, whatsappCloudSendsUsed: 1 } }).toArray();
  const results = [];
  for (const account of accounts) {
    const [usage] = await invitations.aggregate([{ $match: { userId: account._id } }, { $group: { _id: null, links: { $sum: 1 }, people: { $sum: { $ifNull: ["$allowedGuests", 1] } }, ids: { $push: "$_id" } } }]).toArray();
    const ids = usage?.ids || [];
    const [answers] = ids.length ? await rsvps.aggregate([{ $match: { invitationId: { $in: ids } } }, { $sort: { createdAt: -1 } },
      { $group: { _id: "$invitationId", attending: { $first: "$attending" }, count: { $first: "$numberOfGuests" } } },
      { $group: { _id: null, responded: { $sum: 1 }, attendingPeople: { $sum: { $cond: [{ $eq: ["$attending", "Yes"] }, { $ifNull: ["$count", 1] }, 0] } } } }]).toArray() : [];
    const historicalEventSends = await sends.countDocuments({ userId: account._id, creditPool: { $exists: false }, creditState: { $in: ["reserved", "consumed"] } });
    const complimentary = account.tier === "pro" ? (account.whatsappCloudIncludedSends ?? 100) : 0;
    results.push({ accountId: String(account._id), ref: tag(account._id), ...classify({ tier: account.tier, links: usage?.links || 0, people: usage?.people || 0,
      responded: answers?.responded || 0, attendingPeople: answers?.attendingPeople || 0, historicalEventSends,
      complimentaryRemaining: Math.max(0, complimentary - (account.whatsappCloudSendsUsed || 0)) }) });
  }
  const byCategory = results.reduce((counts, row) => ({ ...counts, [row.category]: (counts[row.category] || 0) + 1 }), {});
  const output = JSON.stringify({ changesNothing: true, unifiedPeople: PEOPLE, original: ORIGINAL, accounts: results.length, byCategory,
    historicalEventSendsOnWeddingCounter: results.reduce((sum, row) => sum + (row.whatsapp?.historicalEventSendsOnWeddingCounter || 0), 0), results }, null, 2);
  if (args.out) fs.writeFileSync(args.out, output); else console.log(output);
  console.error(`Assessed ${results.length} original wedding accounts. Nothing was changed.`);
  await mongoose.disconnect();
}

if (require.main === module) main().catch(async (error) => { console.error("Assessment failed:", error.message); await mongoose.disconnect().catch(() => {}); process.exit(1); });
module.exports = { classify, PEOPLE, ORIGINAL };
