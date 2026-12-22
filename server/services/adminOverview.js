const mongoose = require("mongoose");
const User = require("../models/User");
const EventWorkspace = require("../models/EventWorkspace");
const EventEntitlement = require("../models/EventEntitlement");
const EventPurchase = require("../models/EventPurchase");
const WhatsAppPackCheckout = require("../models/WhatsAppPackCheckout");
const WhatsAppEventSend = require("../models/WhatsAppEventSend");
const WhatsAppSendLedger = require("../models/WhatsAppSendLedger");
const VendorProfile = require("../models/VendorProfile");
const VendorPayment = require("../models/VendorPayment");
const VendorInquiry = require("../models/VendorInquiry");
const ModerationCase = require("../models/ModerationCase");

// Platform metrics for the Super Admin overview (Milestone 5). Every number is
// counted from the connected database at request time; nothing is estimated or
// filled in. The response says which database and environment it came from.
const DAY = 24 * 60 * 60 * 1000;
const RANGES = { "7d": 7, "30d": 30, "90d": 90, "365d": 365 };

function window(query = {}) {
  const now = new Date();
  if (query.from && !Number.isNaN(Date.parse(query.from))) {
    const from = new Date(query.from);
    const to = query.to && !Number.isNaN(Date.parse(query.to)) ? new Date(new Date(query.to).getTime() + DAY - 1) : now;
    return { key: "custom", from, to };
  }
  const key = query.range === "all" ? "all" : RANGES[query.range] ? query.range : "30d";
  return { key, from: key === "all" ? new Date(0) : new Date(now - RANGES[key] * DAY), to: now };
}
const bucketFormat = (w) => (w.key === "all" || (w.to - w.from) > 120 * DAY ? "%Y-%m" : "%Y-%m-%d");

async function series(Model, match, w, sumField) {
  const rows = await Model.aggregate([{ $match: match }, { $group: { _id: { $dateToString: { format: bucketFormat(w), date: "$createdAt" } }, n: { $sum: 1 }, ...(sumField ? { total: { $sum: `$${sumField}` } } : {}) } }, { $sort: { _id: 1 } }]);
  const point = (bucket, r) => ({ bucket, count: r?.n || 0, ...(sumField ? { amountNgn: (r?.total || 0) / 100 } : {}) });
  if (!rows.length) return [];
  // Fill the gaps so every day (or month) in the window has a bar; otherwise
  // quiet days vanish and a few busy days look like a steady trend.
  const monthly = bucketFormat(w) === "%Y-%m";
  const byKey = new Map(rows.map((r) => [r._id, r]));
  const key = (d) => d.toISOString().slice(0, monthly ? 7 : 10);
  const start = new Date(Math.max(w.from.getTime(), w.key === "all" ? new Date(rows[0]._id).getTime() : w.from.getTime()));
  const cursor = monthly ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1)) : new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  const out = [];
  while (cursor <= w.to && out.length < 400) {
    out.push(point(key(cursor), byKey.get(key(cursor))));
    if (monthly) cursor.setUTCMonth(cursor.getUTCMonth() + 1); else cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}
const toMap = (rows) => Object.fromEntries(rows.map((r) => [r._id ?? "unknown", r.n]));

async function overview(query = {}) {
  const w = window(query);
  const inRange = { createdAt: { $gte: w.from, $lte: w.to } };
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date();
  const [
    users, usersNew, userSeries, platform, legacy, suspended, organizers,
    eventsByType, eventsDraft, eventsPublished, eventsReadyUnpublished, eventsCompleted, eventsUpcoming, eventsRestricted, eventsTotal, legacyEvents, eventSeries, plans,
    purchaseStats, purchaseSeries, packStats, waSends, waLegacySends, balances,
    vendorStatus, vendorListings, vendorRevenue, inquiriesNew, inquiriesUnread,
    caseStats, highCases, refundOpen, paymentProblems,
  ] = await Promise.all([
    User.countDocuments({}), User.countDocuments(inRange), series(User, inRange, w),
    User.countDocuments({ role: "admin" }), User.countDocuments({ role: "user", accountMode: { $ne: "events" }, partner1Name: { $nin: [null, ""] } }),
    User.countDocuments({ "accountStatus.state": "suspended" }), EventWorkspace.distinct("ownerUserId", { dataSource: "workspace" }).then((ids) => ids.length),
    EventWorkspace.aggregate([{ $match: { dataSource: "workspace" } }, { $group: { _id: "$type", n: { $sum: 1 } } }, { $sort: { n: -1 } }]),
    EventWorkspace.countDocuments({ dataSource: "workspace", setupState: "draft" }),
    EventWorkspace.countDocuments({ dataSource: "workspace", "invitationSettings.published": true }),
    EventWorkspace.countDocuments({ dataSource: "workspace", setupState: "ready", "invitationSettings.published": { $ne: true }, "shared.eventDate": { $not: { $lt: today } } }),
    EventWorkspace.countDocuments({ dataSource: "workspace", setupState: "ready", "shared.eventDate": { $lt: today } }),
    EventWorkspace.countDocuments({ dataSource: "workspace", "invitationSettings.published": true, "shared.eventDate": { $gte: today } }),
    EventWorkspace.countDocuments({ "adminRestriction.restricted": true }),
    EventWorkspace.countDocuments({ dataSource: "workspace" }), EventWorkspace.countDocuments({ dataSource: "legacy_user" }),
    series(EventWorkspace, { dataSource: "workspace", ...inRange }, w),
    EventEntitlement.aggregate([{ $group: { _id: "$tier", n: { $sum: 1 } } }]),
    EventPurchase.aggregate([{ $match: { status: "success", ...inRange } }, { $group: { _id: { kind: { $ifNull: ["$kind", "activation"] }, tier: "$tier" }, n: { $sum: 1 }, total: { $sum: "$amountKobo" } } }]),
    series(EventPurchase, { status: "success", ...inRange }, w, "amountKobo"),
    WhatsAppPackCheckout.aggregate([{ $match: { status: "success", ...inRange } }, { $group: { _id: null, n: { $sum: 1 }, sends: { $sum: "$sends" }, total: { $sum: "$amountKobo" } } }]),
    WhatsAppEventSend.aggregate([{ $match: { ...inRange, status: { $nin: ["pending", "skipped"] } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    WhatsAppSendLedger.countDocuments({ ...inRange, status: "accepted" }),
    User.aggregate([{ $project: { b: { $subtract: [{ $add: [{ $ifNull: ["$whatsappCloudIncludedSends", 0] }, { $ifNull: ["$whatsappCloudExtraSends", 0] }] }, { $add: [{ $ifNull: ["$whatsappCloudSendsUsed", 0] }, { $ifNull: ["$whatsappEventSendsUsed", 0] }] }] } } }, { $match: { b: { $gt: 0 } } }, { $group: { _id: null, total: { $sum: "$b" }, accounts: { $sum: 1 } } }]),
    VendorProfile.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    VendorProfile.find({ status: "approved" }).select("listing moderationHold status").lean(),
    VendorPayment.aggregate([{ $match: { status: "success", ...inRange } }, { $group: { _id: null, n: { $sum: 1 }, total: { $sum: "$amountKobo" } } }]),
    VendorInquiry.countDocuments(inRange), VendorInquiry.countDocuments({ status: "new" }),
    ModerationCase.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    ModerationCase.countDocuments({ status: { $in: ["open", "in_review"] }, severity: "high" }),
    EventPurchase.countDocuments({ "review.state": { $in: ["open", "refund_approved"] } }),
    EventPurchase.countDocuments({ $or: [{ status: "duplicate" }, { status: "rejected", providerStatus: "success" }], "review.state": { $nin: ["refunded", "closed_no_refund"] } }),
  ]);
  const listing = { trials: 0, paid: 0, expired: 0, onHold: 0, live: 0 };
  for (const p of vendorListings) {
    const l = p.listing || {};
    if (p.moderationHold) listing.onHold += 1;
    if (l.visibleUntil && l.visibleUntil > now && !p.moderationHold && !l.pausedAt) listing.live += 1;
    if (l.paidThrough && l.paidThrough > now) listing.paid += 1;
    else if (l.trialEndsAt && l.trialEndsAt > now) listing.trials += 1;
    else if (l.trialAuthorizedAt || l.paidThrough) listing.expired += 1;
  }
  const planCounts = toMap(plans);
  const purchases = { classic: 0, plus: 0, pro: 0, upgrades: 0, revenueNgn: 0, upgradeRevenueNgn: 0 };
  for (const p of purchaseStats) {
    purchases.revenueNgn += p.total / 100;
    if (p._id.kind === "upgrade") { purchases.upgrades += p.n; purchases.upgradeRevenueNgn += p.total / 100; }
    else purchases[p._id.tier === "free" ? "classic" : p._id.tier] += p.n;
  }
  const vendors = toMap(vendorStatus);
  const cases = toMap(caseStats);
  const sendCounts = toMap(waSends);
  const pending = [
    { key: "vendors", label: "Vendors waiting for review", count: vendors.pending_review || 0, link: "/super-admin/vendors?status=pending_review" },
    { key: "cases", label: "Open moderation cases", count: (cases.open || 0) + (cases.in_review || 0), link: "/super-admin/moderation" },
    { key: "high", label: "High-severity cases", count: highCases, link: "/super-admin/moderation?severity=high" },
    { key: "refunds", label: "Refund reviews in progress", count: refundOpen, link: "/super-admin/payments?view=attention" },
    { key: "payments", label: "Duplicate or unapplied payments", count: paymentProblems, link: "/super-admin/payments?view=attention" },
    { key: "inquiries", label: "Unread vendor inquiries (vendors' inboxes)", count: inquiriesUnread, link: null },
  ];
  return {
    window: { key: w.key, from: w.key === "all" ? null : w.from, to: w.to },
    source: { database: mongoose.connection.name, environment: process.env.NODE_ENV || "development", generatedAt: new Date() },
    users: { total: users, newInRange: usersNew, organizers, vendors: Object.values(vendors).reduce((a, b) => a + b, 0), legacyWeddings: legacy, platformStaff: platform, suspended, series: userSeries },
    events: { total: eventsTotal, legacyWeddingDashboards: legacyEvents, byType: eventsByType.map((t) => ({ type: t._id, count: t.n })),
      byPlan: { classic: planCounts.free || 0, plus: planCounts.plus || 0, pro: planCounts.pro || 0, none: Math.max(0, eventsTotal - (planCounts.free || 0) - (planCounts.plus || 0) - (planCounts.pro || 0)) },
      lifecycle: { draft: eventsDraft, ready: eventsReadyUnpublished, published: eventsPublished, completed: eventsCompleted }, upcomingPublished: eventsUpcoming, restricted: eventsRestricted, series: eventSeries },
    purchases: { ...purchases, series: purchaseSeries },
    whatsapp: { packsSold: packStats[0]?.n || 0, creditsSold: packStats[0]?.sends || 0, revenueNgn: (packStats[0]?.total || 0) / 100, outstandingCredits: balances[0]?.total || 0,
      accountsWithCredits: balances[0]?.accounts || 0, eventSends: Object.values(sendCounts).reduce((a, b) => a + b, 0), sendsByStatus: sendCounts, originalDashboardSends: waLegacySends },
    vendors: { byStatus: vendors, approved: vendors.approved || 0, pending: vendors.pending_review || 0, suspended: vendors.suspended || 0, listing,
      revenueNgn: (vendorRevenue[0]?.total || 0) / 100, paymentsInRange: vendorRevenue[0]?.n || 0, inquiriesInRange: inquiriesNew, billingNote: "Manual ₦3,000 payments for 30-day periods. Recurring billing is not built yet." },
    moderation: { byStatus: cases, open: (cases.open || 0) + (cases.in_review || 0), high: highCases },
    pending,
  };
}

module.exports = { overview, window };
