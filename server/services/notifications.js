const Notification = require("../models/Notification");
const User = require("../models/User");

// In-app notifications (Milestone 5). Delivery is in-app only; the email column
// records "logged_locally" and nothing is sent to a provider from here.
const PREF_FOR_KIND = {
  vendor_inquiry: "vendorInquiries",
  listing_reminder: "listingReminders",
  vendor_review: "vendorReview",
  admin_alert: "adminAlerts",
};
const DEFAULT_PREFS = { vendorInquiries: true, listingReminders: true, vendorReview: true, adminAlerts: true };
const prefsOf = (user) => ({ ...DEFAULT_PREFS, ...(user?.notificationPrefs?.toObject ? user.notificationPrefs.toObject() : user?.notificationPrefs || {}) });

// Creates one notification unless the user turned that kind off. A dedupeKey
// makes repeated calls (reminder runs, retries) safe.
async function notify(userId, { audience, kind, title, body = "", link = "", dedupeKey }) {
  const user = await User.findById(userId).select("notificationPrefs").lean();
  if (!user) return null;
  const pref = PREF_FOR_KIND[kind];
  if (pref && prefsOf(user)[pref] === false) return { skipped: "preference" };
  try {
    return await Notification.create({ userId, audience, kind, title: String(title).slice(0, 160), body: String(body).slice(0, 600), link, dedupeKey,
      delivery: { inApp: true, email: "logged_locally" } });
  } catch (error) {
    if (error.code === 11000) return { skipped: "duplicate" };
    throw error;
  }
}
// Never lets a notification failure break the action that triggered it.
const notifySafely = (...args) => notify(...args).catch((error) => { console.error("[NOTIFY]", error.message); return null; });

async function notifyAdmins({ kind = "admin_alert", title, body, link, dedupeKey, permission = "moderation.manage" }) {
  const { can } = require("../utils/adminAccess");
  const admins = await User.find({ role: "admin", adminRoles: { $exists: true, $ne: [] } }).select("role adminRoles accountStatus").lean();
  const targets = admins.filter((a) => can(a, permission));
  await Promise.all(targets.map((a) => notifySafely(a._id, { audience: "admin", kind, title, body, link, dedupeKey: dedupeKey ? `${dedupeKey}:${a._id}` : undefined })));
  return targets.length;
}

const view = (n) => ({ id: String(n._id), kind: n.kind, audience: n.audience, title: n.title, body: n.body, link: n.link, readAt: n.readAt, createdAt: n.createdAt, delivery: n.delivery });
async function mine(userId, query = {}) {
  const filter = { userId };
  if (query.unread === "true") filter.readAt = null;
  const [items, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).limit(50).lean(),
    Notification.countDocuments({ userId, readAt: null }),
  ]);
  const user = await User.findById(userId).select("notificationPrefs role adminRoles").lean();
  return { notifications: items.map(view), unread, prefs: prefsOf(user) };
}
// For the header bell, which asks often: a count and nothing else.
const unreadCount = async (userId) => ({ unread: await Notification.countDocuments({ userId, readAt: null }) });
async function markRead(userId, ids) {
  const filter = { userId, readAt: null };
  if (Array.isArray(ids) && ids.length) filter._id = { $in: ids.filter((id) => /^[a-f0-9]{24}$/i.test(String(id))) };
  const result = await Notification.updateMany(filter, { $set: { readAt: new Date() } });
  return { marked: result.modifiedCount };
}
async function setPrefs(userId, input = {}) {
  const next = {};
  for (const key of Object.keys(DEFAULT_PREFS)) if (typeof input[key] === "boolean") next[`notificationPrefs.${key}`] = input[key];
  if (!Object.keys(next).length) { const e = new Error("Choose a notification setting to change."); e.status = 400; throw e; }
  const user = await User.findById(userId).select("notificationPrefs");
  if (!user.notificationPrefs) user.notificationPrefs = { ...DEFAULT_PREFS };
  for (const [path, value] of Object.entries(next)) user.set(path, value);
  await user.save({ validateModifiedOnly: true });
  return { prefs: prefsOf(user) };
}

// Listing renewal reminders: one per listing period, 5 days and 1 day before it
// ends, and once when it has ended. Safe to run repeatedly (dedupe keys).
async function runListingReminders(now = new Date()) {
  const VendorProfile = require("../models/VendorProfile");
  const DAY = 24 * 60 * 60 * 1000;
  const profiles = await VendorProfile.find({ status: "approved", "listing.visibleUntil": { $ne: null, $lte: new Date(now.getTime() + 5 * DAY), $gte: new Date(now.getTime() - 7 * DAY) } })
    .select("userId businessName listing").lean();
  let created = 0;
  for (const p of profiles) {
    const until = new Date(p.listing.visibleUntil);
    const left = Math.ceil((until - now) / DAY);
    const stage = left <= 0 ? "ended" : left <= 1 ? "1d" : "5d";
    const period = until.toISOString().slice(0, 10);
    const trial = p.listing.trialEndsAt && !(p.listing.paidThrough && p.listing.paidThrough > p.listing.trialEndsAt);
    const title = stage === "ended" ? `Your ${trial ? "free trial" : "listing period"} has ended` : `Your listing ends in ${left} day${left === 1 ? "" : "s"}`;
    const body = stage === "ended" ? "Your profile is kept but hidden from search. Pay ₦3,000 for another 30 days when you are ready. Nothing renews automatically."
      : `${p.businessName || "Your profile"} stays listed until ${until.toDateString()}. Renewal is manual: pay ₦3,000 for 30 more days. Nothing is charged automatically.`;
    const result = await notifySafely(p.userId, { audience: "vendor", kind: "listing_reminder", title, body, link: "/vendor/listing", dedupeKey: `listing:${p._id}:${period}:${stage}` });
    if (result && result._id) created += 1;
  }
  return { checked: profiles.length, created };
}

module.exports = { notify, notifySafely, notifyAdmins, mine, unreadCount, markRead, setPrefs, runListingReminders, DEFAULT_PREFS, PREF_FOR_KIND };
