const crypto = require("node:crypto");
const VendorPayment = require("../models/VendorPayment");
const VendorProfile = require("../models/VendorProfile");
const User = require("../models/User");
const { paystack } = require("./paystackClient");
const { matchPrice } = require("../utils/paystackAmount");
const { LISTING_PRICE_NGN, LISTING_PERIOD_DAYS, LISTING_PRICING_VERSION } = require("../utils/vendorCatalog");
const { ownerView, log, fail, DAY } = require("./vendorWorkspace");

// ₦3,000 buys one 30-day public listing period (Milestone 4). It is a one-off
// Paystack payment: no subscription plan, no saved card authorisation, so
// nothing can be charged again without the vendor starting a new checkout.
// Activation only after server-side checks of reference, amount, currency,
// mode, account, profile and a server-issued price signature (verify or webhook,
// both idempotent).
const PAYMENT_TYPE = "vendor_listing";
const PENDING = new Set(["ongoing", "pending", "processing", "queued", "abandoned", "send_birthday", "send_otp", "send_pin", "send_phone", "send_address", "open_url"]);
const REFERENCE = /^vowlink-vendor-[0-9a-f-]{36}$/;
const site = () => (process.env.PUBLIC_SITE_URL || process.env.CLIENT_URL || process.env.FRONTEND_URL || "https://vowlink.co").replace(/\/+$/, "");
const signature = (secret, payment) => crypto.createHmac("sha256", secret).update(JSON.stringify([PAYMENT_TYPE, payment.pricingVersion, String(payment.profileId),
  String(payment.userId), payment.email, payment.reference, "NGN", payment.amountKobo, payment.periodDays])).digest("hex");
const paymentView = (p) => ({ reference: p.reference, amountNgn: p.amountKobo / 100, periodDays: p.periodDays,
  status: p.status === "initialized" && p.providerStatus && p.providerStatus !== "initialized" ? "pending" : p.status,
  createdAt: p.createdAt, paidAt: p.paidAt || null, periodStart: p.periodStart || null, periodEnd: p.periodEnd || null });

async function history(userId) {
  const payments = await VendorPayment.find({ userId }).sort({ createdAt: -1 }).limit(12);
  return { payments: payments.map(paymentView), priceNgn: LISTING_PRICE_NGN, periodDays: LISTING_PERIOD_DAYS, checkoutConfigured: paystack().configured() };
}

async function initialize(userId, input) {
  if (input && typeof input === "object" && Object.keys(input).length) throw fail(400, "The listing price is set by VowLink. Send an empty request.");
  const profile = await VendorProfile.findOne({ userId });
  if (!profile) throw fail(404, "Turn on your vendor workspace first.", "VENDOR_NOT_ACTIVATED");
  if (profile.status !== "approved") throw fail(409, "Your profile needs to be approved before it can be listed.", "NOT_APPROVED");
  // At most one period bought ahead, so nobody pays far in advance by mistake.
  const paidAhead = profile.listing?.visibleUntil && profile.listing.visibleUntil.getTime() - Date.now() > 5 * DAY;
  if (paidAhead) throw fail(409, "Your listing already runs for more than 5 days. You can add a paid period in its last 5 days.", "ALREADY_PAID");
  const owner = await User.findById(userId).select("email");
  if (!owner) throw fail(401, "Sign in to continue.");
  const client = paystack();
  if (!client.configured()) throw fail(503, "Payments are not available right now. Nothing has been charged.", "CHECKOUT_UNAVAILABLE");
  const payment = await VendorPayment.create({ reference: `vowlink-vendor-${crypto.randomUUID()}`, userId, profileId: profile._id, email: owner.email.toLowerCase(),
    amountKobo: LISTING_PRICE_NGN * 100, periodDays: LISTING_PERIOD_DAYS, pricingVersion: LISTING_PRICING_VERSION });
  const metadata = { paymentType: PAYMENT_TYPE, profileId: String(profile._id), paymentId: String(payment._id), userId: String(userId),
    pricingVersion: payment.pricingVersion, periodDays: payment.periodDays, priceSignature: signature(client.secret(), payment) };
  try {
    // No `plan` and no recurring channel: Paystack creates a single charge only.
    const checkout = await client.initialize({ email: payment.email, amount: payment.amountKobo, reference: payment.reference, metadata, callbackUrl: `${site()}/vendor/listing` });
    return { reference: payment.reference, authorizationUrl: checkout.authorizationUrl, amountNgn: LISTING_PRICE_NGN, periodDays: LISTING_PERIOD_DAYS, currency: "NGN" };
  } catch (error) {
    await VendorPayment.updateOne({ _id: payment._id, status: "initialized" }, { $set: { status: "failed", failureReason: "Checkout could not be started." } });
    throw error.status ? error : fail(502, "Could not start checkout. Nothing has been charged. Please retry.");
  }
}

function assess(payment, transaction, secret, expectedMode) {
  const metadata = transaction?.metadata || {};
  if (!transaction || transaction.reference !== payment.reference) return { outcome: "rejected", reason: "Reference mismatch." };
  if (transaction.domain && transaction.domain !== expectedMode) return { outcome: "rejected", reason: "Payment mode mismatch." };
  if (metadata.paymentType !== PAYMENT_TYPE || metadata.profileId !== String(payment.profileId) || metadata.paymentId !== String(payment._id) ||
      metadata.userId !== String(payment.userId) || metadata.pricingVersion !== payment.pricingVersion || Number(metadata.periodDays) !== payment.periodDays) {
    return { outcome: "rejected", reason: "Payment details do not match this listing." };
  }
  const expected = signature(secret, payment);
  if (typeof metadata.priceSignature !== "string" || metadata.priceSignature.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(metadata.priceSignature), Buffer.from(expected))) return { outcome: "rejected", reason: "Price signature mismatch." };
  const status = String(transaction.status || "");
  if (status === "failed") return { outcome: "failed", reason: transaction.gateway_response || "The payment was not completed." };
  if (status === "reversed") return { outcome: "rejected", reason: "The payment was reversed." };
  if (status !== "success") return { outcome: PENDING.has(status) || !status ? "pending" : "rejected", reason: status ? `Provider status: ${status}.` : "" };
  if (transaction.currency !== "NGN") return { outcome: "rejected", reason: "Amount or currency mismatch." };
  const price = matchPrice(transaction, payment.amountKobo);
  if (price === "incomplete") return { outcome: "incomplete", reason: "Fee details missing from the provider event." };
  if (price !== "match") return { outcome: "rejected", reason: "Amount or currency mismatch." };
  if (String(transaction.customer?.email || "").toLowerCase() !== payment.email) return { outcome: "rejected", reason: "Customer mismatch." };
  return { outcome: "success" };
}

// A declined card can be retried on the same Paystack checkout, so "failed" is not final.
const UNSETTLED = ["initialized", "failed"];
async function settle(payment, transaction, via) {
  if (!UNSETTLED.includes(payment.status)) return payment;
  const client = paystack();
  let verdict = assess(payment, transaction, client.secret(), client.mode());
  if (verdict.outcome === "incomplete" && via === "webhook") { transaction = await client.verify(payment.reference); verdict = assess(payment, transaction, client.secret(), client.mode()); }
  if (verdict.outcome === "incomplete") verdict = { outcome: "rejected", reason: "Amount or currency mismatch." };
  if (verdict.outcome === "pending") {
    return (await VendorPayment.findOneAndUpdate({ _id: payment._id, status: "initialized" }, { $set: { providerStatus: String(transaction?.status || "pending") } }, { returnDocument: "after" })) || VendorPayment.findById(payment._id);
  }
  if (verdict.outcome !== "success") {
    if (verdict.outcome === "rejected") console.warn(`[VENDOR PAYMENT] Rejected ${payment.reference}: ${verdict.reason}`);
    return (await VendorPayment.findOneAndUpdate({ _id: payment._id, status: { $in: UNSETTLED } },
      { $set: { status: verdict.outcome, providerStatus: String(transaction?.status || ""), failureReason: verdict.reason } }, { returnDocument: "after" })) || VendorPayment.findById(payment._id);
  }
  // Claim the payment first; only the winner of a verify/webhook race extends the listing.
  const now = new Date();
  const claimed = await VendorPayment.findOneAndUpdate({ _id: payment._id, status: { $in: UNSETTLED } },
    { $set: { status: "success", failureReason: "", providerStatus: "success", paidAt: transaction.paid_at ? new Date(transaction.paid_at) : now, settledVia: via } }, { returnDocument: "after" });
  if (!claimed) return VendorPayment.findById(payment._id);
  // New period starts at the later of now, the current paid end and the trial end (renewing early never loses days).
  const periodMs = payment.periodDays * DAY;
  const updated = await VendorProfile.findOneAndUpdate({ _id: payment.profileId, userId: payment.userId }, [
    { $set: { "listing.paidThrough": { $add: [{ $max: [now, { $ifNull: ["$listing.paidThrough", now] }, { $ifNull: ["$listing.trialEndsAt", now] }] }, periodMs] } } },
    { $set: { "listing.visibleUntil": { $max: ["$listing.paidThrough", { $ifNull: ["$listing.trialEndsAt", now] }] }, "listing.pausedAt": null, revision: { $add: ["$revision", 1] } } },
  ], { returnDocument: "after", updatePipeline: true });
  if (updated) {
    const periodEnd = updated.listing.paidThrough;
    await Promise.all([
      VendorPayment.updateOne({ _id: payment._id }, { $set: { periodStart: new Date(periodEnd.getTime() - periodMs), periodEnd } }),
      VendorProfile.updateOne({ _id: updated._id }, log("system", `Paid listing until ${periodEnd.toISOString().slice(0, 10)}`, `Payment ${payment.reference}`)),
    ]);
  } else {
    await VendorPayment.updateOne({ _id: payment._id }, { $set: { failureReason: "Paid but the vendor profile was not found. Needs manual review." } });
    console.warn(`[VENDOR PAYMENT] Paid listing ${payment.reference} has no profile; needs manual review.`);
  }
  return VendorPayment.findById(payment._id);
}

async function verify(userId, reference) {
  if (typeof reference !== "string" || !REFERENCE.test(reference)) throw fail(404, "Payment not found.");
  const payment = await VendorPayment.findOne({ reference, userId });
  if (!payment) throw fail(404, "Payment not found.");
  let settled = payment;
  if (payment.status === "initialized") settled = await settle(payment, await paystack().verify(reference), "verify");
  else if (payment.status === "failed") {
    const transaction = await paystack().verify(reference).catch(() => null);
    if (transaction?.status === "success") settled = await settle(payment, transaction, "verify");
  }
  const profile = await VendorProfile.findOne({ userId });
  return { payment: paymentView(settled), profile: profile ? ownerView(profile) : null };
}

async function applyWebhook(data) {
  if (data?.metadata?.paymentType !== PAYMENT_TYPE) return false;
  const payment = typeof data.reference === "string" && REFERENCE.test(data.reference) && await VendorPayment.findOne({ reference: data.reference });
  if (!payment) { console.warn("[VENDOR PAYMENT] Webhook for unknown vendor payment reference"); return true; }
  await settle(payment, data, "webhook");
  return true;
}

module.exports = { history, initialize, verify, applyWebhook, assess, PAYMENT_TYPE };
