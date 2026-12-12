const EventPurchase = require("../models/EventPurchase");
const WhatsAppPackCheckout = require("../models/WhatsAppPackCheckout");
const VendorPayment = require("../models/VendorPayment");
const VendorProfile = require("../models/VendorProfile");
const User = require("../models/User");
const audit = require("./adminAudit");
const reviews = require("./eventPaymentReviews");
const { listingState } = require("./vendorWorkspace");

// Read-only view of every VowLink payment (Milestone 5). Nothing here creates,
// edits or refunds a payment. The only write is the existing event-payment
// review trail, which records decisions; refunds happen in the Paystack dashboard.
const TIER_LABEL = { free: "Classic", plus: "Plus", pro: "Pro" };
const KINDS = ["event_plan", "event_upgrade", "whatsapp_credits", "vendor_listing"];
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const dateRange = (query) => {
  const range = {};
  if (query.from && !Number.isNaN(Date.parse(query.from))) range.$gte = new Date(query.from);
  if (query.to && !Number.isNaN(Date.parse(query.to))) range.$lte = new Date(new Date(query.to).getTime() + 24 * 60 * 60 * 1000 - 1);
  return Object.keys(range).length ? range : null;
};

async function ledger(query = {}) {
  const kinds = KINDS.includes(query.kind) ? [query.kind] : KINDS;
  const range = dateRange(query);
  const ref = typeof query.reference === "string" && query.reference.trim() ? query.reference.trim().slice(0, 80) : null;
  const status = typeof query.status === "string" && /^[a-z_]{3,20}$/.test(query.status) ? query.status : null;
  const base = (extra = {}) => ({ ...(range ? { createdAt: range } : {}), ...(ref ? { reference: ref } : {}), ...(status ? { status } : {}), ...extra });
  const LIMIT = 300;
  const [plans, packs, vendor] = await Promise.all([
    kinds.some((k) => k.startsWith("event_")) ? EventPurchase.find(base(kinds.length === 1 ? (kinds[0] === "event_upgrade" ? { kind: "upgrade" } : { kind: { $ne: "upgrade" } }) : {}))
      .select("reference userId workspaceId tier kind fromTier amountKobo customerFeeKobo status providerStatus failureReason paidAt createdAt review.state").sort({ createdAt: -1 }).limit(LIMIT).lean() : [],
    kinds.includes("whatsapp_credits") ? WhatsAppPackCheckout.find(base()).select("reference userId workspaceId sends amountKobo status failureReason createdAt").sort({ createdAt: -1 }).limit(LIMIT).lean() : [],
    kinds.includes("vendor_listing") ? VendorPayment.find(base()).select("reference userId profileId amountKobo status failureReason paidAt periodEnd createdAt settledVia").sort({ createdAt: -1 }).limit(LIMIT).lean() : [],
  ]);
  const rows = [
    ...plans.map((p) => ({ kind: p.kind === "upgrade" ? "event_upgrade" : "event_plan", reference: p.reference, userId: String(p.userId), targetId: String(p.workspaceId),
      label: `${TIER_LABEL[p.tier]}${p.kind === "upgrade" ? ` upgrade from ${TIER_LABEL[p.fromTier]}` : " event plan"}`, amountNgn: p.amountKobo / 100,
      feeNgn: p.customerFeeKobo ? p.customerFeeKobo / 100 : 0, status: p.status, failureReason: p.failureReason || "", review: p.review?.state || null, at: p.paidAt || p.createdAt })),
    ...packs.map((p) => ({ kind: "whatsapp_credits", reference: p.reference, userId: String(p.userId), targetId: String(p.workspaceId), label: `${p.sends} WhatsApp credits`,
      amountNgn: p.amountKobo / 100, feeNgn: 0, status: p.status, failureReason: p.failureReason || "", review: null, at: p.createdAt })),
    ...vendor.map((p) => ({ kind: "vendor_listing", reference: p.reference, userId: String(p.userId), targetId: String(p.profileId), label: "Vendor listing, 30 days (manual renewal)",
      amountNgn: p.amountKobo / 100, feeNgn: 0, status: p.status, failureReason: p.failureReason || "", review: null, at: p.paidAt || p.createdAt })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at));
  const users = await User.find({ _id: { $in: [...new Set(rows.map((r) => r.userId))] } }).select("email").lean();
  const emailBy = new Map(users.map((u) => [String(u._id), u.email]));
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const slice = rows.slice((page - 1) * 25, page * 25).map((r) => ({ ...r, email: emailBy.get(r.userId) || "" }));
  const totals = rows.reduce((acc, r) => { if (r.status === "success") { acc.successNgn += r.amountNgn; acc.successCount += 1; } else if (["failed", "rejected"].includes(r.status)) acc.failed += 1; else if (r.status === "duplicate") acc.duplicate += 1; return acc; }, { successNgn: 0, successCount: 0, failed: 0, duplicate: 0 });
  return { payments: slice, total: rows.length, page, pages: Math.max(1, Math.ceil(rows.length / 25)), totals, capped: rows.length >= LIMIT };
}

// Items a person should look at: failed or duplicate charges, money taken but
// not applied, open refund reviews, and vendor listings ending soon.
async function attention() {
  const DAY = 24 * 60 * 60 * 1000;
  const now = new Date();
  const [problemPlans, problemPacks, problemVendor, openReviews, listings] = await Promise.all([
    EventPurchase.find({ $or: [{ status: "duplicate" }, { status: "rejected", providerStatus: "success" }, { status: "failed", createdAt: { $gt: new Date(now - 30 * DAY) } }] })
      .select("reference userId tier kind status providerStatus failureReason createdAt review.state").sort({ createdAt: -1 }).limit(50).lean(),
    WhatsAppPackCheckout.find({ status: { $in: ["failed", "rejected"] }, createdAt: { $gt: new Date(now - 30 * DAY) } }).select("reference userId sends status failureReason createdAt").limit(50).lean(),
    VendorPayment.find({ status: { $in: ["failed", "rejected"] }, createdAt: { $gt: new Date(now - 30 * DAY) } }).select("reference userId status failureReason createdAt").limit(50).lean(),
    reviews.listReviews({ state: "open" }).then(async (open) => [...open, ...await reviews.listReviews({ state: "refund_approved" })]),
    VendorProfile.find({ status: "approved" }).select("businessName userId listing status moderationHold").lean(),
  ]);
  const vendorStatus = listings.map((p) => ({ id: String(p._id), businessName: p.businessName, ...listingState(p, now) }));
  return {
    problems: [
      ...problemPlans.map((p) => ({ kind: p.kind === "upgrade" ? "event_upgrade" : "event_plan", reference: p.reference, status: p.status, issue: p.status === "duplicate" ? "Duplicate charge" : p.status === "rejected" ? "Paid but not applied" : "Failed payment", note: p.failureReason || "", review: p.review?.state || null, at: p.createdAt })),
      ...problemPacks.map((p) => ({ kind: "whatsapp_credits", reference: p.reference, status: p.status, issue: "Failed payment", note: p.failureReason || "", at: p.createdAt })),
      ...problemVendor.map((p) => ({ kind: "vendor_listing", reference: p.reference, status: p.status, issue: "Failed payment", note: p.failureReason || "", at: p.createdAt })),
    ].sort((a, b) => new Date(b.at) - new Date(a.at)),
    refundReviews: openReviews,
    vendors: {
      trials: vendorStatus.filter((v) => v.state === "trial"),
      paid: vendorStatus.filter((v) => v.state === "paid"),
      endingSoon: vendorStatus.filter((v) => v.live && v.daysLeft <= 5),
      expired: vendorStatus.filter((v) => v.state === "expired"),
      trialAvailable: vendorStatus.filter((v) => v.state === "trial_available"),
    },
    note: "Vendor listings are paid manually, ₦3,000 for each 30-day period. There is no automatic recurring billing yet.",
  };
}

async function review(admin, reference, input) {
  const before = (await EventPurchase.findOne({ reference }).select("review.state status").lean()) || null;
  const payment = await reviews.reviewAction(admin.id, reference, input);
  await audit.record(admin, { action: `payment.${input?.action}`, targetType: "payment", targetId: reference, summary: `Payment review: ${String(input?.action).replace(/_/g, " ")} on ${reference}`,
    reason: typeof input?.note === "string" ? input.note : "", before: before ? { review: before.review?.state || null } : null, after: { review: payment.review?.state || null } });
  return { payment, audit: await audit.forTarget("payment", reference) };
}

async function detail(reference) {
  if (typeof reference !== "string" || !/^[A-Za-z0-9_.:-]{3,100}$/.test(reference)) throw fail(404, "Payment not found.");
  const plan = await EventPurchase.findOne({ reference }).lean();
  if (plan) {
    const [list] = await Promise.all([reviews.listReviews({})]);
    const reviewed = list.find((p) => p.reference === reference);
    const owner = await User.findById(plan.userId).select("email").lean();
    return { kind: plan.kind === "upgrade" ? "event_upgrade" : "event_plan", reference, email: owner?.email || "", userId: String(plan.userId), workspaceId: String(plan.workspaceId),
      label: `${TIER_LABEL[plan.tier]}${plan.kind === "upgrade" ? ` upgrade from ${TIER_LABEL[plan.fromTier]}` : " event plan"}`, amountNgn: plan.amountKobo / 100, paidAmountNgn: plan.paidAmountKobo ? plan.paidAmountKobo / 100 : null,
      feeNgn: plan.customerFeeKobo ? plan.customerFeeKobo / 100 : 0, status: plan.status, providerStatus: plan.providerStatus, failureReason: plan.failureReason, activatedVia: plan.activatedVia || null,
      paidAt: plan.paidAt || null, createdAt: plan.createdAt, review: reviewed?.review || plan.review || null, refund: reviewed?.refund || null, canReview: true, audit: await audit.forTarget("payment", reference) };
  }
  const pack = await WhatsAppPackCheckout.findOne({ reference }).lean();
  const vendor = pack ? null : await VendorPayment.findOne({ reference }).lean();
  const p = pack || vendor;
  if (!p) throw fail(404, "Payment not found.");
  const owner = await User.findById(p.userId).select("email").lean();
  return { kind: pack ? "whatsapp_credits" : "vendor_listing", reference, email: owner?.email || "", userId: String(p.userId), label: pack ? `${pack.sends} WhatsApp credits` : "Vendor listing, 30 days (manual renewal)",
    amountNgn: p.amountKobo / 100, status: p.status, providerStatus: p.providerStatus || "", failureReason: p.failureReason || "", paidAt: p.paidAt || null, periodEnd: p.periodEnd || null, createdAt: p.createdAt,
    canReview: false, reviewNote: "Refund reviews are recorded for event plans only. Handle other refunds in the Paystack dashboard and log a note on the account.", audit: await audit.forTarget("payment", reference) };
}

module.exports = { ledger, attention, review, detail, KINDS };
