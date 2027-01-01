const crypto = require("node:crypto");
const GiftPayment = require("../models/GiftPayment");
const PayoutAccount = require("../models/PayoutAccount");
const User = require("../models/User");
const { paystack } = require("./paystackClient");
const { onlineGiftsEnabled, requireEnabled } = require("./payoutAccounts");
const { giftQuote, quoteView, MIN_GIFT_NGN, MAX_GIFT_NGN, VOWLINK_FEE_PERCENT } = require("../utils/giftFees");
const { splitCharge } = require("../utils/paystackAmount");

// Online cash gifts with a VowLink commission (December 2026 plan). One Paystack
// transaction per gift, split at payment time: the couple's subaccount receives exactly
// the gift and VowLink keeps its 5%. Paystack's fee is added on top by the account's
// "Pass fees to customers" setting, so the guest pays gift + 5% + Paystack fee.
//
// The server is the only place amounts are worked out. A gift is recorded as paid only
// after Paystack's verify API confirms the reference, status, currency, mode, amount,
// subaccount and the couple's share of the split. Anything else is held for review and
// never shown to the couple as received. Verify, webhook and status checks are idempotent:
// each settles a gift at most once. A declined gift stays open, because Paystack lets the guest
// try another card on the same checkout.
const PAYMENT_TYPE = "cash_gift";
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const OPEN = ["pending", "failed"];
const REFERENCE = /^vowlink-gift-[0-9a-f-]{36}$/;
const PENDING = new Set(["ongoing", "pending", "processing", "queued", "abandoned", "send_birthday", "send_otp", "send_pin", "send_phone", "send_address", "open_url"]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const site = () => (process.env.PUBLIC_SITE_URL || process.env.CLIENT_URL || process.env.FRONTEND_URL || "https://vowlink.co").replace(/\/+$/, "");

// --- Who can receive gifts --------------------------------------------------------------
// Online gifts are live for a page only when the switch is on, the couple turned them on
// and they have a payout account for the current Paystack mode.
async function payoutFor(ownerUserId) {
  if (!onlineGiftsEnabled() || !paystack().configured()) return null;
  return PayoutAccount.findOne({ userId: ownerUserId, mode: paystack().mode() }).lean();
}
const eventOnline = async (event) => Boolean(event.gifts?.enabled && event.gifts?.online && await payoutFor(event.ownerUserId));
const weddingOnline = async (user) => Boolean(user?.registryEnabled && user?.registryOnlineGifts && await payoutFor(user._id));
// What a guest page shows about online gifts.
const guestOffer = () => ({ minNgn: MIN_GIFT_NGN, maxNgn: MAX_GIFT_NGN, feePercent: VOWLINK_FEE_PERCENT });

async function eventTarget(token) {
  const { guest, event } = await require("./workspaceInvitations").publicInvitation(String(token || ""));
  if (require("../utils/eventLifecycle").stateOf(event) === "cancelled") throw fail(409, "This event has been cancelled, so online gifts are closed.", "GIFTS_CLOSED");
  if (!event.gifts?.enabled || !event.gifts?.online) throw fail(404, "Online gifts are not available for this event.", "GIFTS_UNAVAILABLE");
  const payout = await payoutFor(event.ownerUserId);
  if (!payout) throw fail(404, "Online gifts are not available for this event.", "GIFTS_UNAVAILABLE");
  return { kind: "event", ownerUserId: event.ownerUserId, workspaceId: event._id, invitationId: guest._id, payout,
    callbackUrl: `${site()}/event-invite/${guest.slug}` };
}
async function weddingTarget(slug) {
  if (typeof slug !== "string" || !slug || slug.length > 200) throw fail(404, "Invitation not found.");
  const invitation = await require("../models/Invitation").findOne({ slug }).select("_id slug userId").lean();
  const user = invitation && await User.findById(invitation.userId).select("tier role registryEnabled registryOnlineGifts weddingLifecycle").lean();
  if (!user || user.role !== "user" || (user.tier || "unpaid") === "unpaid") throw fail(404, "Invitation not found.");
  if (require("../utils/weddingLifecycle").isCancelled(user)) throw fail(409, "This wedding has been cancelled, so online gifts are closed.", "GIFTS_CLOSED");
  if (!user.registryEnabled || !user.registryOnlineGifts) throw fail(404, "Online gifts are not available for this wedding.", "GIFTS_UNAVAILABLE");
  const payout = await payoutFor(user._id);
  if (!payout) throw fail(404, "Online gifts are not available for this wedding.", "GIFTS_UNAVAILABLE");
  return { kind: "wedding", ownerUserId: user._id, invitationId: invitation._id, payout, callbackUrl: `${site()}/invite/${encodeURIComponent(invitation.slug)}` };
}

// --- Guest checkout -----------------------------------------------------------------------
function quote(amount) {
  requireEnabled();
  return { ...quoteView(giftQuote(amount)), minNgn: MIN_GIFT_NGN, maxNgn: MAX_GIFT_NGN };
}
function guestInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some((key) => !["amount", "guestName", "guestEmail", "message", "hideName"].includes(key))) throw fail(400, "Unexpected request fields.");
  const guestName = typeof input.guestName === "string" ? input.guestName.trim() : "";
  if (!guestName || guestName.length > 120) throw fail(400, "Enter your name (up to 120 characters).");
  const guestEmail = typeof input.guestEmail === "string" ? input.guestEmail.trim().toLowerCase() : "";
  if (guestEmail.length > 254 || !EMAIL.test(guestEmail)) throw fail(400, "Enter your email address, for your Paystack receipt.");
  if (input.message !== undefined && input.message !== null && typeof input.message !== "string") throw fail(400, "Check your message.");
  const message = (input.message || "").trim();
  if (message.length > 500) throw fail(400, "Keep your message under 500 characters.");
  if (input.hideName !== undefined && typeof input.hideName !== "boolean") throw fail(400, "Check the hide-name choice.");
  return { quote: giftQuote(input.amount), guestName, guestEmail, message, hideName: input.hideName === true };
}
async function start(kind, token, input) {
  requireEnabled();
  const values = guestInput(input);
  const target = kind === "event" ? await eventTarget(token) : await weddingTarget(token);
  const client = paystack();
  const { quote: q } = values;
  const gift = await GiftPayment.create({ ownerUserId: target.ownerUserId, kind: target.kind, ...(target.workspaceId ? { workspaceId: target.workspaceId } : {}),
    invitationId: target.invitationId, mode: client.mode(), subaccountCode: target.payout.subaccountCode, payoutLast4: target.payout.last4,
    reference: `vowlink-gift-${crypto.randomUUID()}`, currency: "NGN", feePercent: q.feePercent, giftKobo: q.giftKobo, vowlinkFeeKobo: q.vowlinkFeeKobo,
    requestKobo: q.requestKobo, quotedPaystackFeeKobo: q.paystackFeeKobo, quotedTotalKobo: q.totalKobo,
    guestName: values.guestName, guestEmail: values.guestEmail, message: values.message, hideName: values.hideName });
  try {
    const checkout = await client.initialize({ email: gift.guestEmail, amount: gift.requestKobo, reference: gift.reference,
      metadata: { paymentType: PAYMENT_TYPE, giftId: String(gift._id), kind: gift.kind },
      callbackUrl: `${target.callbackUrl}?gift=${encodeURIComponent(gift.reference)}`,
      // The flat charge is VowLink's 5%; Paystack sends the rest of the request (the gift) to the couple.
      split: { subaccount: gift.subaccountCode, transactionCharge: gift.vowlinkFeeKobo, bearer: "account" } });
    return { reference: gift.reference, authorizationUrl: checkout.authorizationUrl, ...quoteView(q) };
  } catch (error) {
    await GiftPayment.updateOne({ _id: gift._id, status: "pending" }, { $set: { status: "failed", holdReason: "Checkout could not be started." } });
    throw error.status ? error : fail(502, "Could not start checkout. Nothing has been charged. Please retry.");
  }
}

// --- Checking a payment -------------------------------------------------------------------
// Paystack can send fees_split as an object or as a JSON string.
function feesSplitOf(transaction) {
  let split = transaction?.fees_split;
  if (typeof split === "string") { try { split = JSON.parse(split); } catch { split = null; } }
  return split && typeof split === "object" ? split : null;
}
const subaccountCodeOf = (transaction) => {
  const sub = transaction?.subaccount;
  return typeof sub === "string" ? sub : sub?.subaccount_code || "";
};
// Pure decision: "paid", "held" (money taken but numbers wrong), "failed", "pending".
function assess(gift, transaction, expectedMode) {
  if (!transaction || transaction.reference !== gift.reference) return { outcome: "pending", reason: "No transaction for this reference yet." };
  const status = String(transaction.status || "");
  if (status === "failed") return { outcome: "failed", reason: transaction.gateway_response || "The payment was not completed." };
  if (status !== "success") return { outcome: PENDING.has(status) || !status ? "pending" : "held", reason: `Provider status: ${status || "unknown"}.` };
  const metadata = typeof transaction.metadata === "string" ? (() => { try { return JSON.parse(transaction.metadata); } catch { return {}; } })() : transaction.metadata || {};
  if (transaction.domain !== expectedMode || gift.mode !== expectedMode) return { outcome: "held", reason: "Payment mode mismatch." };
  if (metadata.paymentType !== PAYMENT_TYPE || metadata.giftId !== String(gift._id)) return { outcome: "held", reason: "Payment details do not match this gift." };
  if (transaction.currency !== "NGN") return { outcome: "held", reason: "Currency mismatch." };
  // The requested amount must be exactly the quote; Paystack's fee on top must be explained by Paystack.
  const charge = splitCharge(transaction);
  if (charge.status !== "ok" || charge.baseKobo !== gift.requestKobo) return { outcome: "held", reason: "Amount does not match the quote." };
  if (subaccountCodeOf(transaction) !== gift.subaccountCode) return { outcome: "held", reason: "The payment did not go to the couple's payout account." };
  // Paystack sends some split numbers as text (in test mode, integration: "50000").
  const split = feesSplitOf(transaction);
  const share = (value) => (Number.isSafeInteger(value) ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : undefined);
  const couple = share(split?.subaccount);
  if (couple === undefined) return { outcome: "held", reason: "Paystack did not report how the payment was split." };
  if (couple !== gift.giftKobo) return { outcome: "held", reason: `The couple's share was ${couple / 100}, not the gift of ${gift.giftKobo / 100}.` };
  return { outcome: "paid", feeKobo: share(split.paystack) ?? share(transaction.fees), vowlinkShareKobo: share(split.integration), coupleShareKobo: couple };
}

// Money Paystack took that a person must look at: an in-app alert for admins who can see
// payments, and an email to EMAIL_ADMIN_ADDRESS when it is set. No guest details in either.
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
async function alertAdmins({ title, reference, reason }) {
  console.warn(`[GIFT PAYMENT] ${title}: ${reference}. ${reason}`);
  try {
    await require("./notifications").notifyAdmins({ title, body: `${reference}: ${reason}`, link: "/super-admin/payments?view=gifts", dedupeKey: `gift-review:${reference}`, permission: "payments.read" });
  } catch (error) { console.error("[GIFT PAYMENT] Admin alert not saved:", error.message); }
  const to = process.env.EMAIL_ADMIN_ADDRESS?.trim();
  // Not awaited: a slow email provider must not delay the answer to Paystack or the guest.
  if (to) require("./transactionalEmail").sendTransactionalEmail({ to, subject: `VowLink: ${title}`,
    html: `<p>${escapeHtml(title)}.</p><p>Reference: <b>${escapeHtml(reference)}</b><br>Reason: ${escapeHtml(reason)}</p><p>See Super Admin, Payments, Gift commission.</p>` })
    .catch((error) => console.warn("[GIFT PAYMENT] Admin email not sent:", error.code || error.message));
}
// Why a page no longer takes gifts, or "" when it still does. New checkouts are refused by
// eventTarget and weddingTarget; this is for a checkout the guest already had open.
async function closedReason(gift) {
  const owner = await User.findById(gift.ownerUserId).select("registryEnabled registryOnlineGifts weddingLifecycle").lean();
  if (!owner) return "The guest paid after the couple's account was deleted.";
  if (gift.kind === "wedding") {
    if (require("../utils/weddingLifecycle").isCancelled(owner)) return "The guest paid after the wedding was cancelled.";
    return owner.registryEnabled && owner.registryOnlineGifts ? "" : "The guest paid after online gifts were turned off.";
  }
  const event = await require("../models/EventWorkspace").findById(gift.workspaceId).lean();
  if (!event) return "The guest paid after the event was deleted.";
  if (require("../utils/eventLifecycle").stateOf(event) === "cancelled") return "The guest paid after the event was cancelled.";
  return event.gifts?.enabled && event.gifts?.online ? "" : "The guest paid after online gifts were turned off.";
}

// Always asks Paystack's verify API, so a webhook body or a guest's request is never trusted on its own.
async function settle(gift, via) {
  if (!OPEN.includes(gift.status)) return gift;
  const client = paystack();
  const transaction = await client.verify(gift.reference);
  const verdict = assess(gift, transaction, client.mode());
  const now = new Date();
  const base = { providerStatus: String(transaction?.status || ""), lastCheckedAt: now };
  if (verdict.outcome === "pending") return (await GiftPayment.findOneAndUpdate({ _id: gift._id, status: { $in: OPEN } }, { $set: base }, { returnDocument: "after" })) || GiftPayment.findById(gift._id);
  const splitOk = verdict.outcome === "paid";
  const closed = splitOk ? await closedReason(gift) : "";
  if (closed) Object.assign(verdict, { outcome: "held", reason: closed });
  const paid = verdict.outcome === "paid", taken = transaction?.status === "success";
  const update = { ...base, status: verdict.outcome, verifiedVia: via, holdReason: paid ? "" : verdict.reason || "",
    ...(taken ? { paidAt: transaction.paid_at ? new Date(transaction.paid_at) : now, paidAmountKobo: Number.isSafeInteger(transaction.amount) ? transaction.amount : undefined,
      channel: String(transaction.channel || ""), providerTransactionId: transaction.id ? String(transaction.id) : undefined } : {}),
    ...(splitOk ? { paystackFeeKobo: verdict.feeKobo, coupleShareKobo: verdict.coupleShareKobo, vowlinkShareKobo: verdict.vowlinkShareKobo } : {}) };
  for (const key of Object.keys(update)) if (update[key] === undefined) delete update[key];
  const settled = await GiftPayment.findOneAndUpdate({ _id: gift._id, status: { $in: OPEN } }, { $set: update }, { returnDocument: "after" });
  if (settled?.status === "held") await alertAdmins({ title: "Online gift held for review", reference: settled.reference, reason: settled.holdReason });
  return settled || GiftPayment.findById(gift._id);
}

// Called from the signed Paystack webhook. Returns true when this was a gift.
async function applyWebhook(data) {
  const metadata = typeof data?.metadata === "string" ? (() => { try { return JSON.parse(data.metadata); } catch { return {}; } })() : data?.metadata;
  if (metadata?.paymentType !== PAYMENT_TYPE) return false;
  const gift = typeof data.reference === "string" && REFERENCE.test(data.reference) && await GiftPayment.findOne({ reference: data.reference });
  if (!gift) {
    await alertAdmins({ title: "Gift payment without a record", reference: String(data.reference || "unknown").slice(0, 100), reason: "Paystack reported a paid gift that VowLink has no record of." });
    return true;
  }
  await settle(gift, "webhook");
  return true;
}
// Signed refund.processed webhook. Refunds are issued by a person in the Paystack dashboard.
// Paystack recovers a refund from VowLink's main balance first; if that is not enough it may
// deduct the rest from the couple's subaccount settlements (Paystack support, December 2026).
// Keep VowLink's balance topped up so refunds do not reach the couple.
async function applyRefund(data) {
  const reference = data?.transaction_reference || data?.transaction?.reference;
  if (typeof reference !== "string" || !REFERENCE.test(reference)) return false;
  const amount = Number.isSafeInteger(data.amount) ? data.amount : undefined;
  await GiftPayment.updateOne({ reference, status: { $in: ["paid", "held"] } }, { $set: { status: "refunded", refundedAt: new Date(), ...(amount ? { refundedKobo: amount } : {}) } });
  return true;
}

// Unpaid attempts keep a guest's name and email for no reason after a while, so they are deleted
// after 30 days. Paystack is asked about each one first: a paid gift whose webhook was missed is
// recorded instead of deleted, and one Paystack cannot answer for is left for the next run.
const UNPAID_DAYS = 30, DAY_MS = 24 * 60 * 60 * 1000;
async function deleteUnpaidGifts({ now = new Date(), limit = 500 } = {}) {
  const result = { checked: 0, deleted: 0, settled: 0, skipped: 0 };
  if (!paystack().configured()) return result;
  const mode = paystack().mode();
  // A live gift can only be checked with a live key; a test gift is never real money.
  const old = await GiftPayment.find({ status: { $in: OPEN }, createdAt: { $lt: new Date(now.getTime() - UNPAID_DAYS * DAY_MS) }, mode: { $in: ["test", mode] } })
    .sort({ lastCheckedAt: 1, createdAt: 1 }).limit(limit);
  for (const gift of old) {
    result.checked += 1;
    if (gift.mode === mode) {
      try {
        if (!OPEN.includes((await settle(gift, "verify")).status)) { result.settled += 1; continue; }
      } catch (error) {
        if (error.code !== "TRANSACTION_NOT_FOUND") {
          result.skipped += 1;
          await GiftPayment.updateOne({ _id: gift._id }, { $set: { lastCheckedAt: new Date() } }); // others go first next time
          continue;
        }
      }
    }
    result.deleted += (await GiftPayment.deleteOne({ _id: gift._id, status: { $in: OPEN } })).deletedCount;
  }
  return result;
}
let cleanupTimer = null;
// Off unless GIFT_CLEANUP_ENABLED=true, because it deletes records.
function startGiftCleanup() {
  if (!/^(true|1|yes|on)$/i.test(String(process.env.GIFT_CLEANUP_ENABLED ?? "").trim()) || cleanupTimer) return false;
  const tick = () => deleteUnpaidGifts().then((r) => console.log(`[GIFT CLEANUP] ${r.checked} old unpaid attempts: ${r.deleted} deleted, ${r.settled} settled, ${r.skipped} left.`))
    .catch((error) => console.warn("[GIFT CLEANUP] Failed:", error.message));
  cleanupTimer = setInterval(tick, DAY_MS); cleanupTimer.unref?.();
  setTimeout(tick, 60 * 1000).unref?.();
  return true;
}

// The guest's thank-you page: confirms the payment once and says how it went.
async function guestStatus(reference) {
  if (typeof reference !== "string" || !REFERENCE.test(reference)) throw fail(404, "Gift not found.");
  let gift = await GiftPayment.findOne({ reference });
  if (!gift) throw fail(404, "Gift not found.");
  if (OPEN.includes(gift.status)) gift = await settle(gift, "status").catch(() => gift);
  // Held gifts tell the guest the payment is being checked; the couple sees nothing yet.
  return { status: gift.status === "held" ? "checking" : gift.status, giftNgn: gift.giftKobo / 100, totalNgn: gift.quotedTotalKobo / 100 };
}

// --- Couple and admin views ---------------------------------------------------------------
const giftRow = (gift) => ({ id: String(gift._id), guestName: gift.guestName, hideName: gift.hideName, amountNgn: gift.giftKobo / 100, message: gift.message,
  paidAt: gift.paidAt || gift.createdAt, status: gift.status });
async function listFor(ownerUserId, filter) {
  const payout = await PayoutAccount.findOne({ userId: ownerUserId, mode: paystack().configured() ? paystack().mode() : "test" }).lean();
  // Test and live gifts never mix in what the couple is told they received.
  const gifts = await GiftPayment.find({ ownerUserId, ...filter, ...(paystack().configured() ? { mode: paystack().mode() } : {}), status: { $in: ["paid", "refunded"] } }).sort({ paidAt: -1 }).limit(500).lean();
  const received = gifts.filter((gift) => gift.status === "paid");
  return { enabled: onlineGiftsEnabled(), payout: payout ? { bankName: payout.bankName, last4: payout.last4 } : null,
    totalNgn: received.reduce((sum, gift) => sum + gift.giftKobo, 0) / 100, count: received.length, gifts: gifts.map(giftRow) };
}
async function eventGifts(accountId, id) {
  const event = await require("./workspaceInvitations").ready(accountId, id);
  return { ...(await listFor(event.ownerUserId, { kind: "event", workspaceId: event._id })), online: Boolean(event.gifts?.online) };
}
async function weddingGifts(userId) {
  const user = await User.findById(userId).select("registryOnlineGifts").lean();
  return { ...(await listFor(userId, { kind: "wedding" })), online: Boolean(user?.registryOnlineGifts) };
}
// Turning online gifts on needs a payout account; turning them off is always allowed.
async function setEventOnline(accountId, id, input) {
  if (!input || typeof input !== "object" || Object.keys(input).some((key) => key !== "enabled") || typeof input.enabled !== "boolean") throw fail(400, "Choose on or off.");
  const event = await require("./workspaceInvitations").ready(accountId, id);
  if (input.enabled) { requireEnabled(); if (!await payoutFor(event.ownerUserId)) throw fail(409, "Add the bank account that receives your gifts first.", "PAYOUT_ACCOUNT_REQUIRED"); }
  const EventWorkspace = require("../models/EventWorkspace");
  const gifts = { enabled: input.enabled ? true : Boolean(event.gifts?.enabled), note: event.gifts?.note || "", bankName: event.gifts?.bankName || "",
    accountName: event.gifts?.accountName || "", accountNumber: event.gifts?.accountNumber || "", online: input.enabled };
  // Off again with nothing else to show: hide the gifts section instead of leaving it empty.
  if (!input.enabled && !gifts.note && !gifts.accountNumber) gifts.enabled = false;
  await EventWorkspace.updateOne({ _id: event._id, ownerUserId: accountId }, { $set: { gifts }, $inc: { __v: 1 } }, { runValidators: true });
  return { online: input.enabled, enabled: gifts.enabled };
}
async function setWeddingOnline(userId, input) {
  if (!input || typeof input !== "object" || Object.keys(input).some((key) => key !== "enabled") || typeof input.enabled !== "boolean") throw fail(400, "Choose on or off.");
  if (input.enabled) { requireEnabled(); if (!await payoutFor(userId)) throw fail(409, "Add the bank account that receives your gifts first.", "PAYOUT_ACCOUNT_REQUIRED"); }
  await User.updateOne({ _id: userId, role: "user" }, { $set: { registryOnlineGifts: input.enabled, ...(input.enabled ? { registryEnabled: true } : {}) } });
  return { online: input.enabled };
}

// For the badge in the admin Payments view.
const heldCount = async () => ({ held: await GiftPayment.countDocuments({ status: "held" }) });
// Super admin: commission earned, gifts held for review, and totals to check against Paystack.
async function adminReport(query = {}) {
  const match = { status: { $in: ["paid", "refunded", "held"] } };
  const range = {};
  if (query.from && !Number.isNaN(Date.parse(query.from))) range.$gte = new Date(query.from);
  if (query.to && !Number.isNaN(Date.parse(query.to))) range.$lte = new Date(new Date(query.to).getTime() + 24 * 60 * 60 * 1000 - 1);
  if (Object.keys(range).length) match.paidAt = range;
  const paidOnly = { ...match, status: "paid", ...(paystack().configured() ? { mode: paystack().mode() } : {}) };
  const sums = { gifts: { $sum: "$giftKobo" }, commission: { $sum: "$vowlinkFeeKobo" }, count: { $sum: 1 } };
  const [totals, byDay, byEvent, held, refunded, waiting] = await Promise.all([
    GiftPayment.aggregate([{ $match: paidOnly }, { $group: { _id: null, ...sums, paystackFees: { $sum: { $ifNull: ["$paystackFeeKobo", 0] } } } }]),
    GiftPayment.aggregate([{ $match: paidOnly }, { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$paidAt", timezone: "Africa/Lagos" } }, ...sums } }, { $sort: { _id: -1 } }, { $limit: 90 }]),
    GiftPayment.aggregate([{ $match: paidOnly }, { $group: { _id: { kind: "$kind", workspaceId: "$workspaceId", ownerUserId: "$ownerUserId" }, ...sums } }, { $sort: { commission: -1 } }, { $limit: 100 }]),
    GiftPayment.find({ status: "held" }).sort({ updatedAt: -1 }).limit(100).select("reference kind ownerUserId workspaceId giftKobo paidAmountKobo holdReason paidAt mode").lean(),
    GiftPayment.find({ status: "refunded" }).sort({ refundedAt: -1 }).limit(50).select("reference giftKobo refundedKobo refundedAt").lean(),
    heldCount(),
  ]);
  const naira = (k) => (k || 0) / 100;
  const t = totals[0] || {};
  return {
    enabled: onlineGiftsEnabled(), mode: paystack().configured() ? paystack().mode() : null,
    totals: { gifts: t.count || 0, giftsNgn: naira(t.gifts), commissionNgn: naira(t.commission), paystackFeesNgn: naira(t.paystackFees) },
    heldCount: waiting.held,
    byDay: byDay.map((row) => ({ day: row._id, gifts: row.count, giftsNgn: naira(row.gifts), commissionNgn: naira(row.commission) })),
    byEvent: byEvent.map((row) => ({ kind: row._id.kind, workspaceId: row._id.workspaceId ? String(row._id.workspaceId) : null, ownerUserId: String(row._id.ownerUserId),
      gifts: row.count, giftsNgn: naira(row.gifts), commissionNgn: naira(row.commission) })),
    held: held.map((gift) => ({ reference: gift.reference, kind: gift.kind, ownerUserId: String(gift.ownerUserId), workspaceId: gift.workspaceId ? String(gift.workspaceId) : null,
      giftNgn: naira(gift.giftKobo), paidNgn: naira(gift.paidAmountKobo), reason: gift.holdReason, paidAt: gift.paidAt, mode: gift.mode })),
    refunded: refunded.map((gift) => ({ reference: gift.reference, giftNgn: naira(gift.giftKobo), refundedNgn: naira(gift.refundedKobo), refundedAt: gift.refundedAt })),
  };
}

module.exports = { PAYMENT_TYPE, quote, start, assess, settle, applyWebhook, applyRefund, guestStatus, eventGifts, weddingGifts, setEventOnline, setWeddingOnline,
  adminReport, heldCount, alertAdmins, deleteUnpaidGifts, startGiftCleanup, eventOnline, weddingOnline, guestOffer, payoutFor };
