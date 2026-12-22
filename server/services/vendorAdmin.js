const VendorProfile = require("../models/VendorProfile");
const VendorReport = require("../models/VendorReport");
const VendorProgram = require("../models/VendorProgram");
const VendorPayment = require("../models/VendorPayment");
const VendorInquiry = require("../models/VendorInquiry");
const { CATEGORIES, REPORT_REASONS, TRIAL_SLOTS, TRIAL_PROGRAM_KEY, checksFor } = require("../utils/vendorCatalog");
const { ownerView, listingState, completeness, cleanText, log, fail, trialSlotsLeft } = require("./vendorWorkspace");

// Vendor approval, verification and moderation for Super Admins (Milestone 4).
// Only the pieces this milestone needs; the full Super Admin redesign comes later.
const STATUSES = ["pending_review", "changes_requested", "approved", "rejected", "suspended", "draft"];

const summary = (p, openReports = 0) => ({ id: String(p._id), slug: p.slug, businessName: p.businessName || "Untitled vendor", status: p.status,
  categories: p.categories.map((key) => CATEGORIES[key]?.label || key), primaryCity: p.primaryCity, submittedAt: p.review?.submittedAt || null,
  verified: Boolean(p.verification?.verifiedAt), moderationHold: p.moderationHold, listing: listingState(p), openReports, updatedAt: p.updatedAt,
  cover: p.cover?.url || p.portfolio[0]?.url || null });

async function list(query = {}) {
  const status = STATUSES.includes(query.status) ? query.status : "pending_review";
  const filter = { status };
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 80) : "";
  if (q) filter.businessName = new RegExp(require("./vendorMarketplace").escapeRegex(q), "i");
  const profiles = await VendorProfile.find(filter).sort({ "review.submittedAt": 1, updatedAt: -1 }).limit(100);
  const reportCounts = await VendorReport.aggregate([{ $match: { status: "open", profileId: { $in: profiles.map((p) => p._id) } } }, { $group: { _id: "$profileId", n: { $sum: 1 } } }]);
  const counts = new Map(reportCounts.map((r) => [String(r._id), r.n]));
  const totals = await VendorProfile.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]);
  return { status, vendors: profiles.map((p) => summary(p, counts.get(String(p._id)) || 0)), totals: Object.fromEntries(totals.map((t) => [t._id, t.n])),
    openReports: await VendorReport.countDocuments({ status: "open" }), trial: { slots: TRIAL_SLOTS, left: await trialSlotsLeft() } };
}

const reportView = (r) => ({ id: String(r._id), reason: r.reason, reasonLabel: REPORT_REASONS[r.reason], message: r.message, reporterEmail: r.reporterEmail,
  status: r.status, adminNote: r.adminNote, createdAt: r.createdAt, reviewedAt: r.reviewedAt || null });

async function detail(id) {
  const profile = await VendorProfile.findById(id);
  if (!profile) throw fail(404, "Vendor not found.");
  const [reports, payments, inquiries] = await Promise.all([
    VendorReport.find({ profileId: profile._id }).sort({ createdAt: -1 }).limit(50),
    VendorPayment.find({ profileId: profile._id }).sort({ createdAt: -1 }).limit(10).lean(),
    VendorInquiry.countDocuments({ profileId: profile._id }),
  ]);
  const owner = await require("../models/User").findById(profile.userId).select("email displayName createdAt").lean();
  const checks = profile.verification.checks?.length ? profile.verification.checks : checksFor(profile.categories[0]).map((c) => ({ ...c, verified: false }));
  return { vendor: { ...ownerView(profile), verification: { note: profile.verification.note, verified: Boolean(profile.verification.verifiedAt), checks },
    review: { note: profile.review?.note || "", submittedAt: profile.review?.submittedAt || null, approvedAt: profile.review?.approvedAt || null },
    activity: profile.activity.slice(-30).reverse() },
    owner: owner ? { id: String(owner._id), email: owner.email, name: owner.displayName || "", joinedAt: owner.createdAt } : null,
    reports: reports.map(reportView), payments: payments.map((p) => ({ reference: p.reference, amountNgn: p.amountKobo / 100, status: p.status, paidAt: p.paidAt || null, periodEnd: p.periodEnd || null })),
    inquiries, setup: completeness(profile) };
}

// Reserves one of the first 50 free listing slots. The vendor still has to start it.
async function reserveTrialSlot() {
  await VendorProgram.updateOne({ key: TRIAL_PROGRAM_KEY }, { $setOnInsert: { granted: 0, limit: TRIAL_SLOTS } }, { upsert: true }).catch((error) => { if (error.code !== 11000) throw error; });
  const program = await VendorProgram.findOneAndUpdate({ key: TRIAL_PROGRAM_KEY, $expr: { $lt: ["$granted", "$limit"] } }, { $inc: { granted: 1 } }, { returnDocument: "after" });
  return program ? program.granted : null;
}

async function applyDecision(id, input = {}) {
  const action = input.action;
  const note = cleanText(input.note, 1000);
  const profile = await VendorProfile.findById(id);
  if (!profile) throw fail(404, "Vendor not found.");
  const now = new Date();
  const by = (text) => log("admin", text, note);
  if (action === "approve") {
    if (!["pending_review", "changes_requested", "rejected"].includes(profile.status)) throw fail(409, "Only profiles waiting for review can be approved.");
    // The first approval of an eligible profile reserves a free trial slot, once.
    let slot = profile.listing?.trialSlot || null;
    const firstOffer = !profile.listing?.trialOfferedAt;
    if (firstOffer) slot = await reserveTrialSlot();
    const updated = await VendorProfile.findOneAndUpdate({ _id: id, status: profile.status }, { $set: { status: "approved", "review.note": "", "review.reviewedAt": now,
      "review.approvedAt": profile.review?.approvedAt || now, ...(firstOffer ? { "listing.trialOfferedAt": now, "listing.trialSlot": slot } : {}) }, $inc: { revision: 1 },
      ...by(firstOffer && slot ? `Approved; free listing slot ${slot} of ${TRIAL_SLOTS} reserved` : "Approved") }, { returnDocument: "after" });
    if (!updated) throw fail(409, "This vendor changed while you were reviewing. Reload and try again.");
    return detail(id);
  }
  if (action === "request_changes" || action === "reject") {
    if (!note) throw fail(400, "Tell the vendor what to change or why it was declined.");
    if (!["pending_review", "approved"].includes(profile.status)) throw fail(409, "Only profiles waiting for review or approved can be sent back.");
    const status = action === "reject" ? "rejected" : "changes_requested";
    await VendorProfile.updateOne({ _id: id, status: profile.status }, { $set: { status, "review.note": note, "review.reviewedAt": now }, $inc: { revision: 1 },
      ...by(action === "reject" ? "Declined" : "Changes requested") });
    return detail(id);
  }
  if (action === "suspend") {
    if (!note) throw fail(400, "Add a reason the vendor will see.");
    if (profile.status === "suspended") return detail(id);
    await VendorProfile.updateOne({ _id: id }, { $set: { status: "suspended", "review.note": note, "review.reviewedAt": now }, $inc: { revision: 1 }, ...by("Suspended") });
    return detail(id);
  }
  if (action === "reinstate") {
    if (profile.status !== "suspended") throw fail(409, "Only suspended profiles can be reinstated.");
    await VendorProfile.updateOne({ _id: id, status: "suspended" }, { $set: { status: profile.review?.approvedAt ? "approved" : "pending_review", "review.note": "", moderationHold: false }, $inc: { revision: 1 }, ...by("Reinstated") });
    return detail(id);
  }
  if (action === "release_hold") {
    await VendorProfile.updateOne({ _id: id }, { $set: { moderationHold: false }, $inc: { revision: 1 }, ...by("Moderation hold released") });
    return detail(id);
  }
  if (action === "hold") {
    await VendorProfile.updateOne({ _id: id }, { $set: { moderationHold: true }, $inc: { revision: 1 }, ...by("Hidden while reports are reviewed") });
    return detail(id);
  }
  throw fail(400, "Choose approve, request changes, decline, suspend, reinstate, hold or release.");
}

async function applyChecks(id, input = {}) {
  const profile = await VendorProfile.findById(id);
  if (!profile) throw fail(404, "Vendor not found.");
  const base = profile.verification.checks?.length ? profile.verification.checks : checksFor(profile.categories[0]).map((c) => ({ ...c, verified: false }));
  const ticked = new Set(Array.isArray(input.verified) ? input.verified.map(String) : []);
  const checks = base.map((c) => ({ key: c.key, label: c.label, verified: ticked.has(c.key) }));
  const all = checks.length > 0 && checks.every((c) => c.verified);
  const was = Boolean(profile.verification.verifiedAt);
  await VendorProfile.updateOne({ _id: id }, { $set: { "verification.checks": checks, "verification.verifiedAt": all ? profile.verification.verifiedAt || new Date() : null }, $inc: { revision: 1 },
    ...(all !== was ? log("admin", all ? "Marked verified" : "Verified badge removed") : {}) });
  return detail(id);
}

async function reports(query = {}) {
  const status = ["open", "resolved", "dismissed"].includes(query.status) ? query.status : "open";
  const items = await VendorReport.find({ status }).sort({ createdAt: -1 }).limit(100).lean();
  const profiles = await VendorProfile.find({ _id: { $in: items.map((r) => r.profileId) } }).select("businessName slug status moderationHold").lean();
  const byId = new Map(profiles.map((p) => [String(p._id), p]));
  return { status, reports: items.map((r) => ({ ...reportView(r), vendor: byId.has(String(r.profileId)) ? { id: String(r.profileId), businessName: byId.get(String(r.profileId)).businessName,
    status: byId.get(String(r.profileId)).status, moderationHold: byId.get(String(r.profileId)).moderationHold } : null })) };
}

async function applyReport(id, input = {}) {
  const status = ["resolved", "dismissed"].includes(input.status) ? input.status : null;
  if (!status) throw fail(400, "Choose resolved or dismissed.");
  const report = await VendorReport.findOneAndUpdate({ _id: id }, { $set: { status, adminNote: cleanText(input.note, 1000), reviewedAt: new Date() } }, { returnDocument: "after" });
  if (!report) throw fail(404, "Report not found.");
  return { report: reportView(report) };
}

// Audited wrappers (Milestone 5): every reviewer action is recorded with the
// reviewer, and the vendor gets an in-app notice for decisions they must see.
const audit = require("./adminAudit");
const { notifySafely } = require("./notifications");
const VENDOR_NOTICE = {
  approve: ["Your vendor profile is approved", "You can now start your listing."],
  request_changes: ["Changes requested on your vendor profile", "See the reviewer's note in your workspace."],
  reject: ["Your vendor profile was declined", "See the reviewer's note in your workspace."],
  suspend: ["Your vendor profile is suspended", "Your profile is hidden. See the note in your workspace or contact VowLink support."],
  reinstate: ["Your vendor profile is reinstated", "Your profile can be listed again."],
};
async function decide(id, input = {}, admin) {
  const before = await VendorProfile.findById(id).select("status moderationHold userId businessName").lean();
  const result = await applyDecision(id, input);
  if (admin) await audit.record(admin, { action: `vendor.${input.action}`, targetType: "vendor", targetId: id, summary: `${String(input.action).replace("_", " ")}: ${before?.businessName || "vendor"}`,
    reason: cleanText(input.note, 1000), before: before && { status: before.status, hidden: before.moderationHold }, after: { status: result.vendor.status, hidden: result.vendor.moderationHold } });
  if (before && VENDOR_NOTICE[input.action]) notifySafely(before.userId, { audience: "vendor", kind: "vendor_review", title: VENDOR_NOTICE[input.action][0], body: VENDOR_NOTICE[input.action][1], link: "/vendor/profile" });
  return { ...result, audit: await audit.forTarget("vendor", id) };
}
async function setChecks(id, input = {}, admin) {
  const before = await VendorProfile.findById(id).select("verification businessName").lean();
  const result = await applyChecks(id, input);
  if (admin) await audit.record(admin, { action: "vendor.verification_checks", targetType: "vendor", targetId: id, summary: `Verification checks updated: ${before?.businessName || "vendor"}`,
    before: { verified: Boolean(before?.verification?.verifiedAt), checks: (before?.verification?.checks || []).filter((c) => c.verified).map((c) => c.key) },
    after: { verified: result.vendor.verification.verified, checks: result.vendor.verification.checks.filter((c) => c.verified).map((c) => c.key) } });
  return { ...result, audit: await audit.forTarget("vendor", id) };
}
async function resolveReport(id, input = {}, admin) {
  const result = await applyReport(id, input);
  const profileId = (await VendorReport.findById(id).select("profileId").lean())?.profileId;
  if (admin && profileId) await audit.record(admin, { action: `vendor_report.${input.status}`, targetType: "vendor", targetId: profileId, summary: `Vendor report ${input.status}`, reason: cleanText(input.note, 1000) });
  return result;
}
// Verification (is this business real?) and listing eligibility (may it appear
// in search, and on what terms?) are shown separately.
async function detailWithAudit(id) {
  const base = await detail(id);
  const profile = await VendorProfile.findById(id).select("listing status").lean();
  const l = profile.listing || {};
  const cases = await require("../models/ModerationCase").find({ targetType: "vendor", targetId: profile._id }).select("category severity status createdAt reports autoHoldAt").sort({ createdAt: -1 }).limit(10).lean();
  return { ...base, audit: await audit.forTarget("vendor", id),
    eligibility: { approved: profile.status === "approved", trialSlot: l.trialSlot || null, trialOfferedAt: l.trialOfferedAt || null, trialStartedAt: l.trialAuthorizedAt || null, trialEndsAt: l.trialEndsAt || null,
      paidThrough: l.paidThrough || null, pausedAt: l.pausedAt || null, slotsLeft: await trialSlotsLeft(), slots: TRIAL_SLOTS,
      billing: "Manual renewal: each ₦3,000 payment adds 30 days. Nothing renews or charges automatically." },
    cases: cases.map((c) => ({ id: String(c._id), category: c.category, severity: c.severity, status: c.status, reports: c.reports.length, autoHold: Boolean(c.autoHoldAt), createdAt: c.createdAt })) };
}

module.exports = { list, detail: detailWithAudit, decide, setChecks, reports, resolveReport, reserveTrialSlot, detailRaw: detail };
