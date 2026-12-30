const crypto = require("node:crypto");
const VendorProfile = require("../models/VendorProfile");
const VendorInquiry = require("../models/VendorInquiry");
const VendorProgram = require("../models/VendorProgram");
const User = require("../models/User");
const { mediaStorage, parseImageUpload } = require("./mediaStorage");
const { CATEGORIES, CATEGORY_KEYS, checksFor, LIMITS, TRIAL_DAYS, TRIAL_SLOTS, TRIAL_PROGRAM_KEY, LISTING_PRICE_NGN, LISTING_PERIOD_DAYS } = require("../utils/vendorCatalog");

// Vendor workspace for an existing VowLink account (Milestone 4). Same login,
// same token: the vendor side is a second workspace on the account. Every
// query is scoped by the signed-in user's id.
const fail = (status, message, code, details) => Object.assign(new Error(message), { status, code, ...(details ? { details } : {}) });
const DAY = 24 * 60 * 60 * 1000;
const EDITABLE = ["draft", "changes_requested", "rejected", "approved"];

const clean = (value, max) => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const cleanText = (value, max) => String(value ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
const list = (value, maxItems, maxLength) => [...new Set((Array.isArray(value) ? value : []).map((item) => clean(item, maxLength)).filter(Boolean))].slice(0, maxItems);
const money = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 100000000) throw fail(400, "Prices must be between ₦0 and ₦100,000,000.");
  return Math.round(number);
};
function phone(value, label) {
  const raw = clean(value, 30);
  if (!raw) return "";
  let digits = raw.replace(/[\s+\-().]/g, "");
  if (/^00/.test(digits)) digits = digits.slice(2);
  if (/^0\d{10}$/.test(digits)) digits = `234${digits.slice(1)}`;
  if (!/^\d{8,15}$/.test(digits)) throw fail(400, `Check the ${label} number. Use digits with an optional country code.`);
  return digits;
}
function website(value) {
  const raw = clean(value, 200);
  if (!raw) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !url.hostname.includes(".")) throw new Error();
    return url.href;
  } catch { throw fail(400, "Enter a website address such as https://yourbusiness.com."); }
}
// Accept "@handle", "handle" or a profile URL; store the bare handle.
function handle(value, label) {
  const raw = clean(value, 120).replace(/^https?:\/\/(www\.)?(instagram\.com|facebook\.com|tiktok\.com|x\.com|twitter\.com)\//i, "").replace(/^@/, "").replace(/[/?#].*$/, "");
  if (!raw) return "";
  if (!/^[A-Za-z0-9._-]{1,60}$/.test(raw)) throw fail(400, `Check the ${label} handle: letters, numbers, dots, dashes and underscores only.`);
  return raw;
}
function email(value) {
  const raw = clean(value, 160).toLowerCase();
  if (!raw) return "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) throw fail(400, "Enter a valid email address.");
  return raw;
}
const slugify = (value) => clean(value, 60).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "vendor";
const log = (by, action, note = "") => ({ $push: { activity: { $each: [{ at: new Date(), by, action, note: clean(note, 600) }], $slice: -50 } } });

// The public listing is visible only while approved, not on hold, not paused and within trial or paid time.
function listingState(profile, now = new Date()) {
  const l = profile.listing || {};
  const live = profile.status === "approved" && !profile.moderationHold && !l.pausedAt && l.visibleUntil && l.visibleUntil > now;
  const trialActive = Boolean(l.trialEndsAt && l.trialEndsAt > now);
  const paidActive = Boolean(l.paidThrough && l.paidThrough > now);
  return {
    live: Boolean(live),
    state: profile.status !== "approved" ? "not_approved" : profile.moderationHold ? "on_hold" : l.pausedAt && l.visibleUntil > now ? "paused"
      : trialActive || paidActive ? (paidActive ? "paid" : "trial") : l.trialSlot && !l.trialAuthorizedAt ? "trial_available" : "expired",
    trialAvailable: Boolean(profile.status === "approved" && l.trialSlot && !l.trialAuthorizedAt),
    trialEndsAt: l.trialEndsAt || null, paidThrough: l.paidThrough || null, visibleUntil: l.visibleUntil || null, pausedAt: l.pausedAt || null,
    daysLeft: l.visibleUntil && l.visibleUntil > now ? Math.ceil((l.visibleUntil - now) / DAY) : 0,
  };
}
const completeness = (p) => {
  const checks = [
    ["Business name and description", Boolean(p.businessName && p.description.length >= 60)],
    ["Category and services", p.categories.length > 0 && p.services.length > 0],
    ["Location", Boolean(p.primaryCity)],
    ["A way to contact you", Boolean(p.contacts.phone || p.contacts.whatsapp || p.contacts.publicEmail)],
    ["At least 3 portfolio photos", p.portfolio.length >= 3],
  ];
  return { checks: checks.map(([label, done]) => ({ label, done })), ready: checks.every(([, done]) => done), done: checks.filter(([, d]) => d).length, total: checks.length };
};
const imageView = (item) => item && { id: String(item._id), url: item.url, caption: item.caption || "" };
const packageView = (item) => ({ id: String(item._id), name: item.name, priceNgn: item.priceNgn ?? null, description: item.description || "", includes: item.includes || [] });

function ownerView(profile) {
  return { id: String(profile._id), slug: profile.slug, revision: profile.revision, status: profile.status,
    businessName: profile.businessName, tagline: profile.tagline, description: profile.description, categories: profile.categories, services: profile.services,
    primaryCity: profile.primaryCity, serviceAreas: profile.serviceAreas, priceFromNgn: profile.priceFromNgn ?? null,
    contacts: { publicEmail: profile.contacts.publicEmail, phone: profile.contacts.phone, whatsapp: profile.contacts.whatsapp, website: profile.contacts.website },
    socials: { ...profile.socials.toObject?.() ?? profile.socials }, logo: imageView(profile.logo), cover: imageView(profile.cover),
    portfolio: profile.portfolio.map(imageView), packages: profile.packages.map(packageView),
    verification: { note: profile.verification.note, verified: Boolean(profile.verification.verifiedAt) },
    review: { note: ["changes_requested", "rejected", "suspended"].includes(profile.status) ? profile.review?.note || "" : "", submittedAt: profile.review?.submittedAt || null, approvedAt: profile.review?.approvedAt || null },
    listing: listingState(profile), moderationHold: profile.moderationHold, setup: completeness(profile), stats: profile.stats,
    activity: profile.activity.slice(-12).reverse().map((item) => ({ at: item.at, by: item.by, action: item.action, note: item.by === "admin" ? item.note : "" })),
    createdAt: profile.createdAt, updatedAt: profile.updatedAt };
}

const catalog = () => ({ categories: CATEGORY_KEYS.map((key) => ({ key, label: CATEGORIES[key].label, services: CATEGORIES[key].services })),
  listing: { priceNgn: LISTING_PRICE_NGN, periodDays: LISTING_PERIOD_DAYS, trialDays: TRIAL_DAYS, trialSlots: TRIAL_SLOTS }, limits: LIMITS });

async function trialSlotsLeft() {
  const program = await VendorProgram.findOne({ key: TRIAL_PROGRAM_KEY }).lean();
  return Math.max(0, TRIAL_SLOTS - (program?.granted || 0));
}

async function account(userId) {
  const user = await User.findById(userId).select("email displayName partner1Name partner2Name role");
  if (!user) throw fail(401, "Sign in to continue.");
  return user;
}
async function mine(userId) {
  return VendorProfile.findOne({ userId });
}
async function overview(userId) {
  await account(userId);
  const profile = await mine(userId);
  const [unread, slotsLeft] = await Promise.all([profile ? VendorInquiry.countDocuments({ vendorUserId: userId, status: "new" }) : 0, trialSlotsLeft()]);
  return { activated: Boolean(profile), profile: profile ? ownerView(profile) : null, unreadInquiries: unread, trialSlotsLeft: slotsLeft, catalog: catalog() };
}

// Turning on the vendor workspace creates one private draft. Repeating it is harmless.
async function activate(userId, input = {}) {
  const user = await account(userId);
  const existing = await mine(userId);
  if (existing) return overview(userId);
  const businessName = clean(input.businessName, 120) || clean(user.displayName, 120);
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = `${slugify(businessName || "vendor")}-${crypto.randomBytes(3).toString("hex")}`;
    try {
      await VendorProfile.create({ userId, slug, businessName, contacts: { publicEmail: "" },
        activity: [{ at: new Date(), by: "vendor", action: "Vendor workspace created" }] });
      break;
    } catch (error) {
      if (error.code !== 11000) throw error;
      if (await mine(userId)) break; // a parallel request created it
    }
  }
  return overview(userId);
}

function parseProfile(input, current) {
  if (!input || typeof input !== "object") throw fail(400, "Send the vendor profile details.");
  const categories = list(input.categories, LIMITS.categories, 40);
  if (categories.some((key) => !CATEGORY_KEYS.includes(key))) throw fail(400, "Choose categories from the list.");
  const packages = (Array.isArray(input.packages) ? input.packages : []).slice(0, LIMITS.packages + 1);
  if (packages.length > LIMITS.packages) throw fail(400, `Add up to ${LIMITS.packages} packages.`);
  return {
    businessName: clean(input.businessName, 120), tagline: clean(input.tagline, 140), description: cleanText(input.description, 2000), categories,
    services: list(input.services, LIMITS.services, 60), primaryCity: clean(input.primaryCity, 80), serviceAreas: list(input.serviceAreas, LIMITS.serviceAreas, 80),
    priceFromNgn: money(input.priceFromNgn),
    contacts: { publicEmail: email(input.contacts?.publicEmail), phone: phone(input.contacts?.phone, "phone"), whatsapp: phone(input.contacts?.whatsapp, "WhatsApp"), website: website(input.contacts?.website) },
    socials: { instagram: handle(input.socials?.instagram, "Instagram"), facebook: handle(input.socials?.facebook, "Facebook"), tiktok: handle(input.socials?.tiktok, "TikTok"), x: handle(input.socials?.x, "X") },
    packages: packages.map((item) => {
      const name = clean(item?.name, 80);
      if (!name) throw fail(400, "Every package needs a name.");
      const existing = item?.id && current.packages.id(item.id);
      return { ...(existing ? { _id: existing._id } : {}), name, priceNgn: money(item.priceNgn), description: cleanText(item.description, 400), includes: list(item.includes, LIMITS.packageIncludes, 80) };
    }),
    verificationNote: cleanText(input.verificationNote, 1000),
  };
}

async function save(userId, input) {
  const profile = await mine(userId);
  if (!profile) throw fail(404, "Turn on your vendor workspace first.", "VENDOR_NOT_ACTIVATED");
  if (!EDITABLE.includes(profile.status)) throw fail(409, profile.status === "pending_review" ? "Your profile is being reviewed. You can edit it again once VowLink replies." : "This profile is suspended. Contact VowLink support.", "PROFILE_LOCKED");
  if (!Number.isInteger(input?.revision) || input.revision !== profile.revision) throw fail(409, "This profile changed in another tab. Reload before saving.", "REVISION_CONFLICT");
  const next = parseProfile(input, profile);
  // A live listing that changes its name or categories goes back to review, so an
  // approved profile cannot be swapped for a different business.
  const identityChanged = profile.status === "approved" && (next.businessName !== profile.businessName || [...next.categories].sort().join() !== [...profile.categories].sort().join());
  const set = { businessName: next.businessName, tagline: next.tagline, description: next.description, categories: next.categories, services: next.services,
    primaryCity: next.primaryCity, serviceAreas: next.serviceAreas, priceFromNgn: next.priceFromNgn, contacts: next.contacts, socials: next.socials, packages: next.packages,
    "verification.note": next.verificationNote, ...(identityChanged ? { status: "pending_review", "review.submittedAt": new Date() } : {}) };
  const updated = await VendorProfile.findOneAndUpdate({ _id: profile._id, userId, revision: profile.revision },
    { $set: set, $inc: { revision: 1 }, ...(identityChanged ? log("vendor", "Name or category changed; sent back for review") : {}) }, { returnDocument: "after", runValidators: true });
  if (!updated) throw fail(409, "This profile changed in another tab. Reload before saving.", "REVISION_CONFLICT");
  return { profile: ownerView(updated), reReview: identityChanged };
}

async function addImage(userId, input) {
  const profile = await mine(userId);
  if (!profile) throw fail(404, "Turn on your vendor workspace first.", "VENDOR_NOT_ACTIVATED");
  if (profile.status === "suspended") throw fail(409, "This profile is suspended. Contact VowLink support.", "PROFILE_LOCKED");
  const kind = ["portfolio", "logo", "cover"].includes(input?.kind) ? input.kind : null;
  if (!kind) throw fail(400, "Choose where the image goes.");
  if (kind === "portfolio" && profile.portfolio.length >= LIMITS.portfolio) throw fail(409, `Your portfolio already has ${LIMITS.portfolio} photos. Remove one first.`);
  const upload = parseImageUpload(input.image);
  const stored = await mediaStorage().upload(upload.dataUri, { folder: "vowlink/vendors" });
  const item = { url: stored.url, storageId: stored.storageId, caption: clean(input.caption, 140) };
  const previous = kind === "portfolio" ? null : profile[kind];
  const update = kind === "portfolio"
    ? await VendorProfile.findOneAndUpdate({ _id: profile._id, [`portfolio.${LIMITS.portfolio - 1}`]: { $exists: false } }, { $push: { portfolio: item }, $inc: { revision: 1 } }, { returnDocument: "after" })
    : await VendorProfile.findOneAndUpdate({ _id: profile._id }, { $set: { [kind]: item }, $inc: { revision: 1 } }, { returnDocument: "after" });
  if (!update) { await mediaStorage().destroy(stored.storageId).catch(() => {}); throw fail(409, `Your portfolio already has ${LIMITS.portfolio} photos. Remove one first.`); }
  if (previous?.storageId) await mediaStorage().destroy(previous.storageId).catch(() => {});
  return { profile: ownerView(update) };
}

async function removeImage(userId, imageId) {
  const profile = await mine(userId);
  if (!profile) throw fail(404, "Turn on your vendor workspace first.", "VENDOR_NOT_ACTIVATED");
  let target = profile.portfolio.id(imageId);
  let update;
  if (target) update = { $pull: { portfolio: { _id: target._id } } };
  else if (profile.logo && String(profile.logo._id) === imageId) { target = profile.logo; update = { $set: { logo: null } }; }
  else if (profile.cover && String(profile.cover._id) === imageId) { target = profile.cover; update = { $set: { cover: null } }; }
  if (!target) throw fail(404, "Image not found.");
  const updated = await VendorProfile.findOneAndUpdate({ _id: profile._id }, { ...update, $inc: { revision: 1 } }, { returnDocument: "after" });
  await mediaStorage().destroy(target.storageId).catch(() => {});
  return { profile: ownerView(updated) };
}

async function submit(userId) {
  const profile = await mine(userId);
  if (!profile) throw fail(404, "Turn on your vendor workspace first.", "VENDOR_NOT_ACTIVATED");
  if (!["draft", "changes_requested", "rejected"].includes(profile.status)) throw fail(409, profile.status === "pending_review" ? "Your profile is already waiting for review." : "This profile cannot be submitted right now.", "NOT_SUBMITTABLE");
  const setup = completeness(profile);
  if (!setup.ready) throw fail(400, `Finish these first: ${setup.checks.filter((c) => !c.done).map((c) => c.label.toLowerCase()).join(", ")}.`, "PROFILE_INCOMPLETE", { setup });
  const updated = await VendorProfile.findOneAndUpdate({ _id: profile._id, status: profile.status },
    { $set: { status: "pending_review", "review.submittedAt": new Date(), "verification.checks": checksFor(profile.categories[0]).map((c) => ({ ...c, verified: false })) },
      $inc: { revision: 1 }, ...log("vendor", "Submitted for review") }, { returnDocument: "after" });
  if (!updated) throw fail(409, "This profile changed in another tab. Reload and try again.", "REVISION_CONFLICT");
  await require("./notifications").notifyAdmins({ title: "Vendor waiting for review", body: updated.businessName || "A vendor profile", link: `/super-admin/vendors/${updated._id}`,
    permission: "vendors.review", dedupeKey: `vendor-submit:${updated._id}:${updated.revision}` }).catch(() => {});
  return { profile: ownerView(updated) };
}

// The vendor explicitly starts the free listing time a reviewer reserved for them.
async function startTrial(userId, input) {
  if (input?.consent !== true) throw fail(400, "Confirm that you want to start the free 30-day listing.", "CONSENT_REQUIRED");
  const profile = await mine(userId);
  if (!profile) throw fail(404, "Turn on your vendor workspace first.", "VENDOR_NOT_ACTIVATED");
  if (profile.status !== "approved") throw fail(409, "Your profile needs to be approved before it can be listed.", "NOT_APPROVED");
  if (!profile.listing?.trialSlot) throw fail(409, "The free listing offer is not available for this profile. You can list it for ₦3,000 for 30 days.", "TRIAL_UNAVAILABLE");
  if (profile.listing.trialAuthorizedAt) return { profile: ownerView(profile) };
  const now = new Date();
  const ends = new Date(now.getTime() + TRIAL_DAYS * DAY);
  const visible = new Date(Math.max(ends.getTime(), profile.listing.paidThrough?.getTime() || 0));
  const updated = await VendorProfile.findOneAndUpdate({ _id: profile._id, "listing.trialAuthorizedAt": null },
    { $set: { "listing.trialAuthorizedAt": now, "listing.trialEndsAt": ends, "listing.visibleUntil": visible, "listing.pausedAt": null }, $inc: { revision: 1 },
      ...log("vendor", "Started the free 30-day listing", "No payment details were taken. Nothing is charged when it ends.") }, { returnDocument: "after" });
  return { profile: ownerView(updated || await mine(userId)) };
}

// Hiding (cancelling) the listing never deletes anything; resuming shows it again while time remains.
async function setPaused(userId, paused) {
  const profile = await mine(userId);
  if (!profile) throw fail(404, "Turn on your vendor workspace first.", "VENDOR_NOT_ACTIVATED");
  const updated = await VendorProfile.findOneAndUpdate({ _id: profile._id }, { $set: { "listing.pausedAt": paused ? new Date() : null }, $inc: { revision: 1 },
    ...log("vendor", paused ? "Listing hidden by the vendor" : "Listing shown again") }, { returnDocument: "after" });
  return { profile: ownerView(updated) };
}

const inquiryView = (item) => ({ id: String(item._id), name: item.name, email: item.email, phone: item.phone, eventType: item.eventType, eventDate: item.eventDate,
  guests: item.guests ?? null, packageName: item.packageName, message: item.message, status: item.status, createdAt: item.createdAt });
async function inquiries(userId, query = {}) {
  if (!(await VendorProfile.exists({ userId }))) throw fail(404, "Turn on your vendor workspace first.", "VENDOR_NOT_ACTIVATED");
  const status = ["new", "read", "archived"].includes(query.status) ? query.status : null;
  const filter = { vendorUserId: userId, ...(status ? { status } : { status: { $ne: "archived" } }) };
  const items = await VendorInquiry.find(filter).sort({ createdAt: -1 }).limit(100).lean();
  return { inquiries: items.map(inquiryView), unread: await VendorInquiry.countDocuments({ vendorUserId: userId, status: "new" }) };
}
async function setInquiryStatus(userId, id, status) {
  if (!["new", "read", "archived"].includes(status)) throw fail(400, "Choose new, read or archived.");
  const item = await VendorInquiry.findOneAndUpdate({ _id: id, vendorUserId: userId }, { $set: { status } }, { returnDocument: "after" }).lean();
  if (!item) throw fail(404, "Inquiry not found.");
  return { inquiry: inquiryView(item) };
}

module.exports = { overview, activate, save, addImage, removeImage, submit, startTrial, setPaused, inquiries, setInquiryStatus, ownerView, listingState, completeness,
  catalog, trialSlotsLeft, clean, cleanText, email, phone, log, fail, DAY };
