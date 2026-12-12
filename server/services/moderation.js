const mongoose = require("mongoose");
const ModerationCase = require("../models/ModerationCase");
const User = require("../models/User");
const audit = require("./adminAudit");
const { notifyAdmins, notifySafely } = require("./notifications");

// One moderation workspace for vendor, event and account reports (Milestone 5).
const DAY = 24 * 60 * 60 * 1000;
const CATEGORIES = {
  fake_listing: { label: "Fake or misleading", severe: true },
  wrong_photos: { label: "Photos are not theirs", severe: false },
  scam_pricing: { label: "Scam or suspicious payment", severe: true },
  bad_contact: { label: "Contact details do not work", severe: false },
  inappropriate: { label: "Inappropriate content", severe: true },
  spam_event: { label: "Spam or fake event", severe: true },
  unsafe_event: { label: "Unsafe or harmful event", severe: true },
  privacy: { label: "Privacy concern", severe: false },
  billing_complaint: { label: "Billing complaint", severe: false },
  account_abuse: { label: "Account abuse", severe: true },
  other: { label: "Something else", severe: false },
};
const EVENT_REASONS = ["spam_event", "unsafe_event", "inappropriate", "privacy", "other"];
const ACCOUNT_REASONS = ["account_abuse", "billing_complaint", "privacy", "other"];
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// Automatic hold rule (reviewed in Milestone 5). Two serious reports used to
// hide a vendor at once. Now a temporary hold is applied only when:
//   - serious reports come from at least two distinct reporters (different
//     network and, when signed in, different accounts), and
//   - at least one reporter is a signed-in account older than 7 days, and
//   - no admin cleared a hold on the same target in the last 30 days.
// Otherwise the case is raised to high severity and admins are alerted, so
// anonymous or freshly made accounts cannot take a listing down on their own.
async function shouldAutoHold(caseDoc, now = new Date()) {
  const severe = caseDoc.reports.filter((r) => r.severe);
  const people = new Set(severe.map((r) => (r.reporterUserId ? `u:${r.reporterUserId}` : `h:${r.reporterHash}`)));
  const networks = new Set(severe.map((r) => r.reporterHash).filter(Boolean));
  if (people.size < 2 || networks.size < 2) return { hold: false, why: "needs two distinct reporters" };
  const accountIds = severe.map((r) => r.reporterUserId).filter(Boolean);
  const trusted = accountIds.length ? await User.exists({ _id: { $in: accountIds }, createdAt: { $lt: new Date(now - 7 * DAY) } }) : null;
  if (!trusted) return { hold: false, why: "no established signed-in reporter" };
  const recentClear = await ModerationCase.exists({ targetType: caseDoc.targetType, targetId: caseDoc.targetId, holdClearedAt: { $gt: new Date(now - 30 * DAY) } });
  if (recentClear) return { hold: false, why: "an admin cleared a hold in the last 30 days" };
  return { hold: true };
}

// Adds a report to the target's open case, creating one when needed.
async function fileReport({ targetType, targetId, targetLabel, reason, message, reporterEmail = "", reporterUserId = null, reporterHash = "" }) {
  if (!CATEGORIES[reason]) throw fail(400, "Choose a reason for the report.");
  const severe = CATEGORIES[reason].severe;
  const report = { reason, message: clean(message, 1200), reporterEmail: clean(reporterEmail, 160).toLowerCase(), reporterUserId, reporterHash, severe };
  let caseDoc = await ModerationCase.findOneAndUpdate(
    { targetType, targetId, status: { $in: ["open", "in_review"] } },
    { $push: { reports: report, history: { by: "reporter", action: "report_added", note: CATEGORIES[reason].label } }, $set: { targetLabel: clean(targetLabel, 160) } },
    { returnDocument: "after" });
  const isNew = !caseDoc;
  if (!caseDoc) caseDoc = await ModerationCase.create({ targetType, targetId, targetLabel: clean(targetLabel, 160), category: reason,
    severity: severe ? "medium" : "low", reports: [report], history: [{ by: "reporter", action: "opened", note: CATEGORIES[reason].label }] });
  const severeCount = caseDoc.reports.filter((r) => r.severe).length;
  let hold = { hold: false };
  if (severe && severeCount >= 2) {
    hold = await shouldAutoHold(caseDoc);
    const set = { severity: "high" };
    const history = [];
    if (hold.hold && !caseDoc.autoHoldAt) { set.autoHoldAt = new Date(); history.push({ by: "system", action: "auto_hold", note: "Temporarily hidden: serious reports from two established reporters. Waiting for review." }); }
    if (!hold.hold && caseDoc.severity !== "high") history.push({ by: "system", action: "escalated", note: `Raised to high severity; not hidden automatically (${hold.why}).` });
    caseDoc = await ModerationCase.findByIdAndUpdate(caseDoc._id, { $set: set, ...(history.length ? { $push: { history: { $each: history } } } : {}) }, { returnDocument: "after" });
  }
  if (isNew || caseDoc.severity === "high") {
    await notifyAdmins({ title: `${isNew ? "New" : "Escalated"} ${targetType} report`, body: `${caseDoc.targetLabel || targetType}: ${CATEGORIES[reason].label}`,
      link: `/super-admin/moderation/${caseDoc._id}`, dedupeKey: `case:${caseDoc._id}:${isNew ? "new" : "high"}` });
  }
  return { caseId: String(caseDoc._id), autoHold: Boolean(hold.hold) };
}

const CASE_ACTIONS = ["assign", "start_review", "note", "resolve", "dismiss", "reopen", "set_severity"];
const STATUSES = ["open", "in_review", "resolved", "dismissed"];
const view = (c, extra = {}) => ({ id: String(c._id), targetType: c.targetType, targetId: String(c.targetId), targetLabel: c.targetLabel, category: c.category,
  categoryLabel: CATEGORIES[c.category]?.label || c.category, severity: c.severity, status: c.status, assignee: c.assigneeEmail || "", reportCount: c.reports.length,
  severeCount: c.reports.filter((r) => r.severe).length, autoHoldAt: c.autoHoldAt, holdClearedAt: c.holdClearedAt, decision: c.decision, createdAt: c.createdAt,
  updatedAt: c.updatedAt, closedAt: c.closedAt, ...extra });

async function list(query = {}) {
  const filter = {};
  if (STATUSES.includes(query.status)) filter.status = query.status;
  else if (query.status !== "all") filter.status = { $in: ["open", "in_review"] };
  if (["vendor", "event", "account"].includes(query.targetType)) filter.targetType = query.targetType;
  if (["low", "medium", "high"].includes(query.severity)) filter.severity = query.severity;
  if (query.assignee === "me" && query.adminEmail) filter.assigneeEmail = query.adminEmail;
  if (query.assignee === "none") filter.assigneeEmail = "";
  if (typeof query.targetId === "string" && mongoose.isValidObjectId(query.targetId)) filter.targetId = query.targetId;
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const [items, total, counts] = await Promise.all([
    ModerationCase.find(filter).sort({ status: 1, severity: -1, updatedAt: -1 }).skip((page - 1) * 25).limit(25).lean(),
    ModerationCase.countDocuments(filter),
    ModerationCase.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
  ]);
  return { cases: items.map((c) => view(c)), total, page, pages: Math.max(1, Math.ceil(total / 25)), counts: Object.fromEntries(counts.map((c) => [c._id, c.n])),
    categories: Object.entries(CATEGORIES).map(([key, v]) => ({ key, label: v.label, severe: v.severe })) };
}

async function targetState(c) {
  if (c.targetType === "vendor") {
    const p = await require("../models/VendorProfile").findById(c.targetId).select("businessName slug status moderationHold userId").lean();
    return p ? { kind: "vendor", name: p.businessName, slug: p.slug, status: p.status, hidden: p.moderationHold, link: `/super-admin/vendors/${p._id}` } : null;
  }
  if (c.targetType === "event") {
    const e = await require("../models/EventWorkspace").findById(c.targetId).select("type shared.title adminRestriction invitationSettings.published ownerUserId").lean();
    return e ? { kind: "event", name: e.shared?.title || "Untitled event", type: e.type, published: Boolean(e.invitationSettings?.published), hidden: Boolean(e.adminRestriction?.restricted), link: `/super-admin/events/${e._id}` } : null;
  }
  const u = await User.findById(c.targetId).select("email displayName partner1Name partner2Name accountStatus").lean();
  return u ? { kind: "account", name: u.displayName || [u.partner1Name, u.partner2Name].filter(Boolean).join(" & ") || u.email, email: u.email, hidden: u.accountStatus?.state === "suspended", link: `/super-admin/users/${u._id}` } : null;
}

async function detail(id) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, "Case not found.");
  const c = await ModerationCase.findById(id).lean();
  if (!c) throw fail(404, "Case not found.");
  // Reporter identity is shown only as an email they chose to give; network hashes stay server-side.
  const reports = c.reports.map((r) => ({ id: String(r._id), reason: r.reason, reasonLabel: CATEGORIES[r.reason]?.label || r.reason, message: r.message, severe: r.severe,
    reporterEmail: r.reporterEmail, signedIn: Boolean(r.reporterUserId), at: r.at }));
  return { case: view(c, { reports, history: [...c.history].reverse(), target: await targetState(c) }), audit: await audit.forTarget("case", c._id) };
}

// Applies a hold or restriction to the case's target, so the decision and the
// visible effect stay together and are both audited.
async function applyTargetEffect(admin, c, effect, note) {
  if (!effect || effect === "none") return null;
  if (c.targetType === "vendor") {
    const VendorProfile = require("../models/VendorProfile");
    const { log } = require("./vendorWorkspace");
    if (effect === "hide") { await VendorProfile.updateOne({ _id: c.targetId }, { $set: { moderationHold: true }, $inc: { revision: 1 }, ...log("admin", "Hidden while a report is reviewed", note) }); return "Vendor hidden from search"; }
    if (effect === "unhide") { await VendorProfile.updateOne({ _id: c.targetId }, { $set: { moderationHold: false }, $inc: { revision: 1 }, ...log("admin", "Moderation hold released", note) }); return "Vendor visible again"; }
    if (effect === "suspend") {
      if (!note) throw fail(400, "Add a reason the vendor will see.");
      await VendorProfile.updateOne({ _id: c.targetId }, { $set: { status: "suspended", "review.note": note, "review.reviewedAt": new Date() }, $inc: { revision: 1 }, ...log("admin", "Suspended", note) });
      return "Vendor suspended";
    }
  }
  if (c.targetType === "event") {
    const events = require("./adminEvents");
    if (effect === "hide") { await events.setRestriction(admin, String(c.targetId), { restricted: true, reason: note || "Restricted while a report is reviewed." }, { fromCase: true }); return "Event restricted"; }
    if (effect === "unhide") { await events.setRestriction(admin, String(c.targetId), { restricted: false, reason: note }, { fromCase: true }); return "Event restriction lifted"; }
  }
  if (c.targetType === "account") {
    const users = require("./adminUsers");
    if (effect === "hide" || effect === "suspend") { await users.setStatus(admin, String(c.targetId), { state: "suspended", reason: note || "Suspended after a report review." }, { fromCase: true }); return "Account suspended"; }
    if (effect === "unhide") { await users.setStatus(admin, String(c.targetId), { state: "active", reason: note }, { fromCase: true }); return "Account reactivated"; }
  }
  throw fail(400, "That action does not apply to this kind of case.");
}

async function act(admin, id, input = {}) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, "Case not found.");
  const action = input.action;
  if (!CASE_ACTIONS.includes(action)) throw fail(400, "Choose a case action.");
  const note = clean(input.note, 1000);
  const c = await ModerationCase.findById(id);
  if (!c) throw fail(404, "Case not found.");
  const before = { status: c.status, severity: c.severity, assignee: c.assigneeEmail };
  const entry = (text) => c.history.push({ by: admin.email, action, note: text });
  if (action === "assign") {
    let email = "";
    if (input.assigneeId) {
      const { can } = require("../utils/adminAccess");
      const a = mongoose.isValidObjectId(input.assigneeId) ? await User.findById(input.assigneeId).select("email role adminRoles accountStatus").lean() : null;
      if (!a || !can(a, "moderation.manage")) throw fail(400, "Assign the case to an admin who can moderate.");
      c.assigneeId = a._id; email = a.email;
    } else { c.assigneeId = null; }
    c.assigneeEmail = email;
    entry(email ? `Assigned to ${email}` : "Unassigned");
  } else if (action === "start_review") {
    if (c.status !== "open") throw fail(409, "Only open cases can move to review.");
    c.status = "in_review"; if (!c.assigneeEmail) { c.assigneeId = admin.id; c.assigneeEmail = admin.email; }
    entry(note || "Review started");
  } else if (action === "note") {
    if (!note) throw fail(400, "Write the note first.");
    entry(note);
  } else if (action === "set_severity") {
    if (!["low", "medium", "high"].includes(input.severity)) throw fail(400, "Choose low, medium or high.");
    c.severity = input.severity; entry(`Severity set to ${input.severity}${note ? `: ${note}` : ""}`);
  } else if (action === "resolve" || action === "dismiss") {
    if (!["open", "in_review"].includes(c.status)) throw fail(409, "This case is already closed.");
    if (!note) throw fail(400, "Record the decision before closing the case.");
    const effect = await applyTargetEffect(admin, c, input.effect, note);
    if (input.effect === "unhide" && c.autoHoldAt) c.holdClearedAt = new Date();
    c.status = action === "resolve" ? "resolved" : "dismissed";
    c.decision = note; c.closedAt = new Date();
    // Keep the Milestone 4 vendor report records in step with the case.
    if (c.targetType === "vendor") await require("../models/VendorReport").updateMany({ profileId: c.targetId, status: "open" }, { $set: { status: c.status, adminNote: note, reviewedAt: new Date() } });
    entry(`${action === "resolve" ? "Resolved" : "Dismissed"}${effect ? ` (${effect})` : ""}: ${note}`);
  } else if (action === "reopen") {
    if (!["resolved", "dismissed"].includes(c.status)) throw fail(409, "Only closed cases can be reopened.");
    if (!note) throw fail(400, "Say why the case is being reopened.");
    const effect = await applyTargetEffect(admin, c, input.effect, note);
    c.status = "in_review"; c.closedAt = null;
    entry(`Reopened${effect ? ` (${effect})` : ""}: ${note}`);
  }
  if (input.effect && input.effect !== "none" && !["resolve", "dismiss", "reopen"].includes(action)) {
    const effect = await applyTargetEffect(admin, c, input.effect, note);
    if (input.effect === "unhide" && c.autoHoldAt) c.holdClearedAt = new Date();
    if (effect) c.history.push({ by: admin.email, action: "effect", note: effect });
  }
  await c.save();
  await audit.record(admin, { action: `case.${action}`, targetType: "case", targetId: c._id, summary: `${action.replace("_", " ")} on ${c.targetType} case "${c.targetLabel}"`,
    reason: note, before, after: { status: c.status, severity: c.severity, assignee: c.assigneeEmail, effect: input.effect || "none" } });
  return detail(id);
}

// Admin-logged complaint, for reports that arrive by email, phone or support.
async function openComplaint(admin, input = {}) {
  const targetType = ["account", "event", "vendor"].includes(input.targetType) ? input.targetType : null;
  if (!targetType || !mongoose.isValidObjectId(input.targetId)) throw fail(400, "Choose what the complaint is about.");
  const reason = CATEGORIES[input.reason] ? input.reason : null;
  if (!reason) throw fail(400, "Choose a category.");
  const message = clean(input.message, 1200);
  if (message.length < 10) throw fail(400, "Describe the complaint (at least 10 characters).");
  const state = await targetState({ targetType, targetId: input.targetId });
  if (!state) throw fail(404, "That account, event or vendor was not found.");
  const result = await fileReport({ targetType, targetId: input.targetId, targetLabel: state.name, reason, message: `Logged by ${admin.email}: ${message}`, reporterEmail: clean(input.reporterEmail, 160) });
  await audit.record(admin, { action: "case.complaint_logged", targetType: "case", targetId: result.caseId, summary: `Logged a ${CATEGORIES[reason].label.toLowerCase()} complaint about ${state.name}`, reason: message });
  return detail(result.caseId);
}

module.exports = { fileReport, list, detail, act, openComplaint, shouldAutoHold, CATEGORIES, EVENT_REASONS, ACCOUNT_REASONS };
