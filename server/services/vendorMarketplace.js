const crypto = require("node:crypto");
const VendorProfile = require("../models/VendorProfile");
const VendorInquiry = require("../models/VendorInquiry");
const VendorReport = require("../models/VendorReport");
const { CATEGORIES, CATEGORY_KEYS, REPORT_REASONS } = require("../utils/vendorCatalog");
const { clean, cleanText, email, phone, log, fail, DAY } = require("./vendorWorkspace");

// Free public vendor discovery (Milestone 4). Only live listings are returned:
// approved, not suspended or on moderation hold, not hidden by the vendor, and
// inside trial or paid time. Contact details and inquiries are free for everyone.
const liveFilter = (now = new Date()) => ({ status: "approved", moderationHold: false, "listing.pausedAt": null, "listing.visibleUntil": { $gt: now } });
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hashSender = (ip) => crypto.createHash("sha256").update(`${process.env.JWT_SECRET || "vowlink"}:vendor:${ip || ""}`).digest("hex").slice(0, 32);
const label = (key) => CATEGORIES[key]?.label || key;

const card = (p) => ({ slug: p.slug, businessName: p.businessName, tagline: p.tagline, categories: p.categories.map((key) => ({ key, label: label(key) })),
  primaryCity: p.primaryCity, serviceAreas: p.serviceAreas.slice(0, 3), priceFromNgn: p.priceFromNgn ?? null, verified: Boolean(p.verification?.verifiedAt),
  cover: p.cover?.url || p.portfolio?.[0]?.url || null, logo: p.logo?.url || null, packages: p.packages?.length || 0 });

async function search(query = {}) {
  const now = new Date();
  const filter = liveFilter(now);
  const q = clean(query.q, 60);
  if (q) {
    const pattern = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ businessName: pattern }, { tagline: pattern }, { services: pattern }, { primaryCity: pattern }, { serviceAreas: pattern }];
  }
  if (CATEGORY_KEYS.includes(query.category)) filter.categories = query.category;
  const city = clean(query.city, 60);
  if (city) { const pattern = new RegExp(`^${escapeRegex(city)}$`, "i"); filter.$and = [{ $or: [{ primaryCity: pattern }, { serviceAreas: pattern }] }]; }
  if (query.verified === "true") filter["verification.verifiedAt"] = { $ne: null };
  const maxPrice = Number(query.maxPrice);
  if (Number.isFinite(maxPrice) && maxPrice > 0) filter.priceFromNgn = { $lte: maxPrice };
  const sort = query.sort === "price" ? { priceFromNgn: 1, businessName: 1 } : query.sort === "name" ? { businessName: 1 } : { "verification.verifiedAt": -1, "review.approvedAt": -1 };
  const page = Math.min(Math.max(parseInt(query.page, 10) || 1, 1), 50);
  const size = 24;
  const [items, total, cities] = await Promise.all([
    VendorProfile.find(filter).sort(sort).skip((page - 1) * size).limit(size).select("slug businessName tagline categories primaryCity serviceAreas priceFromNgn verification.verifiedAt cover logo portfolio packages").lean(),
    VendorProfile.countDocuments(filter),
    VendorProfile.distinct("primaryCity", liveFilter(now)),
  ]);
  return { vendors: items.map(card), total, page, pages: Math.max(1, Math.ceil(total / size)),
    categories: CATEGORY_KEYS.map((key) => ({ key, label: label(key) })), cities: cities.filter(Boolean).sort((a, b) => a.localeCompare(b)) };
}

async function live(slug) {
  if (typeof slug !== "string" || !/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  return VendorProfile.findOne({ slug, ...liveFilter() });
}

async function profile(slug, viewerId) {
  const p = await live(slug);
  if (!p) throw fail(404, "This vendor is not listed right now.", "VENDOR_NOT_LISTED");
  // Owners viewing their own page do not inflate their views.
  if (String(p.userId) !== String(viewerId || "")) await VendorProfile.updateOne({ _id: p._id }, { $inc: { "stats.views": 1 } });
  const c = p.contacts;
  return { vendor: { ...card(p), description: p.description, services: p.services, serviceAreas: p.serviceAreas,
    contacts: { publicEmail: c.publicEmail, phone: c.phone, whatsapp: c.whatsapp, website: c.website }, socials: p.socials,
    portfolio: p.portfolio.map((i) => ({ id: String(i._id), url: i.url, caption: i.caption })),
    packages: p.packages.map((i) => ({ id: String(i._id), name: i.name, priceNgn: i.priceNgn ?? null, description: i.description, includes: i.includes })),
    memberSince: p.review?.approvedAt || p.createdAt, isOwner: String(p.userId) === String(viewerId || "") }, reportReasons: Object.entries(REPORT_REASONS).map(([key, text]) => ({ key, label: text })) };
}

async function inquire(slug, input = {}, { ip, userId } = {}) {
  if (input.website) return { sent: true }; // honeypot: bots fill hidden fields; pretend success
  const p = await live(slug);
  if (!p) throw fail(404, "This vendor is not listed right now.", "VENDOR_NOT_LISTED");
  if (userId && String(p.userId) === String(userId)) throw fail(400, "This is your own listing.", "OWN_LISTING");
  const name = clean(input.name, 120), message = cleanText(input.message, 2000), from = email(input.email);
  if (!name || !from) throw fail(400, "Add your name and email so the vendor can reply.");
  if (message.length < 10) throw fail(400, "Tell the vendor a little about your event (at least 10 characters).");
  const eventDate = /^\d{4}-\d{2}-\d{2}$/.test(String(input.eventDate || "")) ? input.eventDate : "";
  const guests = input.guests === "" || input.guests === undefined || input.guests === null ? null : Math.round(Number(input.guests));
  if (guests !== null && (!Number.isFinite(guests) || guests < 0 || guests > 100000)) throw fail(400, "Enter a guest count between 0 and 100,000.");
  const senderHash = hashSender(ip);
  // A sender can send a few messages a day to the same vendor.
  const recent = await VendorInquiry.countDocuments({ profileId: p._id, senderHash, createdAt: { $gt: new Date(Date.now() - DAY) } });
  if (recent >= 3) throw fail(429, "You have already contacted this vendor today. They will reply to you soon.", "INQUIRY_LIMIT");
  const packageName = clean(input.packageName, 80);
  await VendorInquiry.create({ profileId: p._id, vendorUserId: p.userId, fromUserId: userId || null, name, email: from, phone: phone(input.phone, "phone"),
    eventType: clean(input.eventType, 60), eventDate, guests, packageName: p.packages.some((i) => i.name === packageName) ? packageName : "", message, senderHash });
  await VendorProfile.updateOne({ _id: p._id }, { $inc: { "stats.inquiries": 1 } });
  // In-app alert for the vendor (Milestone 5). Shows the sender's name only; details stay in the inbox.
  await require("./notifications").notifySafely(p.userId, { audience: "vendor", kind: "vendor_inquiry", title: "New inquiry", body: `${name} sent you a message${eventDate ? ` about an event on ${eventDate}` : ""}.`, link: "/vendor/inquiries" });
  return { sent: true };
}

async function report(slug, input = {}, { ip, userId } = {}) {
  const p = await live(slug);
  if (!p) throw fail(404, "This vendor is not listed right now.", "VENDOR_NOT_LISTED");
  if (!REPORT_REASONS[input.reason]) throw fail(400, "Choose a reason for the report.");
  const message = cleanText(input.message, 1200);
  if (message.length < 10) throw fail(400, "Tell us what is wrong (at least 10 characters).");
  const reporterHash = hashSender(ip);
  const duplicate = await VendorReport.exists({ profileId: p._id, reporterHash, createdAt: { $gt: new Date(Date.now() - DAY) } });
  if (duplicate) return { received: true, duplicate: true };
  const reporterEmail = input.email ? email(input.email) : "";
  await VendorReport.create({ profileId: p._id, reason: input.reason, message, reporterEmail, reporterUserId: userId || null, reporterHash });
  // The report also joins the vendor's moderation case (Milestone 5). The case
  // decides whether a temporary hold is justified; see services/moderation.js.
  const { autoHold } = await require("./moderation").fileReport({ targetType: "vendor", targetId: p._id, targetLabel: p.businessName, reason: input.reason,
    message, reporterEmail, reporterUserId: userId || null, reporterHash });
  if (autoHold) await VendorProfile.updateOne({ _id: p._id, moderationHold: false }, { $set: { moderationHold: true }, ...log("system", "Temporarily hidden after serious reports from established reporters; waiting for review") });
  return { received: true };
}

module.exports = { search, profile, inquire, report, liveFilter, escapeRegex };
