// Lets a suspension take effect within seconds instead of when the access token expires.
// The list is read at most every 30 seconds, so requests do not each cost a lookup.
const mongoose = require("mongoose");
const REFRESH_MS = 30 * 1000;
let ids = new Set(), checkedAt = 0, loading = null;

async function load() {
  try {
    const rows = await require("../models/User").find({ "accountStatus.state": "suspended" }).select("_id").lean().maxTimeMS(5000);
    ids = new Set(rows.map((row) => String(row._id)));
  } catch {
    // Keep the last known list: a database problem must not sign everyone out.
    console.warn("[ACCOUNTS] Could not refresh suspended accounts");
  }
  checkedAt = Date.now();
}
async function isSuspended(id) {
  if (mongoose.connection.readyState !== 1) return false;
  if (Date.now() - checkedAt >= REFRESH_MS) {
    loading = loading || load().finally(() => { loading = null; });
    await loading;
  }
  return ids.has(String(id));
}
// Called when an admin changes an account's status, so this server applies it at once.
const setSuspended = (id, suspended) => { if (suspended) ids.add(String(id)); else ids.delete(String(id)); };
module.exports = { isSuspended, setSuspended };
