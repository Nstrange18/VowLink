const crypto = require("node:crypto");
const mongoose = require("mongoose");
const EventPurchase = require("../models/EventPurchase");
const EventEntitlement = require("../models/EventEntitlement");
const EventWorkspace = require("../models/EventWorkspace");
const WorkspaceInvitation = require("../models/WorkspaceInvitation");
const User = require("../models/User");
const { EVENT_PLAN_TIERS, planFor, catalog, PLAN_PRICES_NGN, PRICING_VERSION } = require("../utils/eventPlans");
const { entitlementOf } = require("../utils/workspaceFeatures");
const { invitationsEnabled } = require("../utils/eventInvitationContracts");
const { paystack } = require("./paystackClient");
const { matchPrice, splitCharge } = require("../utils/paystackAmount");

// Event-specific activation: one verified Paystack payment activates one event.
// Activation happens only after server-side verification of reference, amount,
// currency, mode, account, event and a server-issued price signature, whether
// it arrives through the owner's verify call or the signed webhook (both are
// idempotent). No upgrade, refund or credit-transfer rule is implemented.
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const PAYMENT_TYPE = "event_activation";
const PENDING = new Set(["ongoing", "pending", "processing", "queued", "abandoned", "send_birthday", "send_otp", "send_pin", "send_phone", "send_address", "open_url"]);
const TRANSACTION = { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, readPreference: "primary" };
const ready = (accountId, id) => require("./workspaceInvitations").ready(accountId, id);
const site = () => (process.env.PUBLIC_SITE_URL || process.env.CLIENT_URL || process.env.FRONTEND_URL || "https://vowlink.co").replace(/\/+$/, "");
const signature = (secret, purchase) => crypto.createHmac("sha256", secret).update(JSON.stringify([PAYMENT_TYPE, purchase.pricingVersion,
  String(purchase.workspaceId), String(purchase.userId), purchase.email, purchase.reference, purchase.tier, "NGN", purchase.amountKobo])).digest("hex");
const purchaseView = (purchase) => ({ reference: purchase.reference, tier: purchase.tier, label: planFor(purchase.tier).label, amountNgn: purchase.amountKobo / 100,
  status: purchase.status === "initialized" && purchase.providerStatus && purchase.providerStatus !== "initialized" ? "pending" : purchase.status,
  providerStatus: purchase.providerStatus || "", createdAt: purchase.createdAt, paidAt: purchase.paidAt || null });

async function planOverview(accountId, id) {
  const event = await ready(accountId, id);
  const { planSummary } = require("./workspaceInvitations");
  const [guests, purchases] = await Promise.all([
    WorkspaceInvitation.countDocuments({ workspaceId: id, revokedAt: null }),
    EventPurchase.find({ workspaceId: id, userId: accountId }).sort({ createdAt: -1 }).limit(5),
  ]);
  return { plans: catalog(), pricingVersion: PRICING_VERSION, currency: "NGN", plan: planSummary(event),
    usage: { guests, galleryPhotos: event.gallery?.photos?.length || 0 }, purchases: purchases.map(purchaseView),
    checkoutConfigured: paystack().configured(), publicationEnabled: invitationsEnabled(), published: Boolean(event.invitationSettings?.published) };
}

async function initialize(accountId, id, input) {
  if (!input || typeof input !== "object" || Object.keys(input).some((key) => key !== "tier") || !EVENT_PLAN_TIERS.includes(input.tier)) {
    throw fail(400, "Choose Classic, Plus or Pro. The amount is set by VowLink in NGN.");
  }
  const event = await ready(accountId, id);
  if (entitlementOf(event)) throw fail(409, "This event already has an active plan. Plan changes are not available yet.", "PLAN_ACTIVE");
  const plan = planFor(input.tier);
  const guests = await WorkspaceInvitation.countDocuments({ workspaceId: id, revokedAt: null });
  if (guests > plan.guests) throw fail(409, `This event has ${guests} guest invitations. ${plan.label} covers ${plan.guests}; choose a larger plan or remove guests.`, "PLAN_TOO_SMALL");
  const owner = await User.findById(accountId).select("email");
  if (!owner) throw fail(401, "Sign in to continue.");
  const client = paystack();
  const secret = client.secret();
  const purchase = new EventPurchase({ workspaceId: event._id, userId: accountId, tier: input.tier, amountKobo: PLAN_PRICES_NGN[input.tier] * 100,
    pricingVersion: PRICING_VERSION, reference: `vowlink-event-${crypto.randomUUID()}`, email: owner.email.toLowerCase(), currency: "NGN" });
  await purchase.save();
  const metadata = { paymentType: PAYMENT_TYPE, workspaceId: String(event._id), purchaseId: String(purchase._id), userId: String(accountId),
    tier: purchase.tier, pricingVersion: purchase.pricingVersion, priceSignature: signature(secret, purchase) };
  try {
    const checkout = await client.initialize({ email: purchase.email, amount: purchase.amountKobo, reference: purchase.reference, metadata,
      callbackUrl: `${site()}/events/${event._id}/plan` });
    return { reference: purchase.reference, authorizationUrl: checkout.authorizationUrl, accessCode: checkout.accessCode,
      amountNgn: purchase.amountKobo / 100, currency: "NGN", tier: purchase.tier, pricingVersion: purchase.pricingVersion };
  } catch (error) {
    await EventPurchase.updateOne({ _id: purchase._id, status: "initialized" }, { $set: { status: "failed", failureReason: "Checkout could not be started." } });
    throw error.status ? error : fail(502, "Could not start checkout. Nothing has been charged. Please retry.");
  }
}

// Decide what a provider transaction means for this purchase. Pure checks only.
function assess(purchase, transaction, secret, expectedMode) {
  const metadata = transaction?.metadata || {};
  if (!transaction || transaction.reference !== purchase.reference) return { outcome: "rejected", reason: "Reference mismatch." };
  if (transaction.domain && transaction.domain !== expectedMode) return { outcome: "rejected", reason: "Payment mode mismatch." };
  if (metadata.paymentType !== PAYMENT_TYPE || metadata.workspaceId !== String(purchase.workspaceId) || metadata.purchaseId !== String(purchase._id) ||
      metadata.userId !== String(purchase.userId) || metadata.tier !== purchase.tier || metadata.pricingVersion !== purchase.pricingVersion) {
    return { outcome: "rejected", reason: "Payment details do not match this event." };
  }
  const expected = signature(secret, purchase);
  if (typeof metadata.priceSignature !== "string" || metadata.priceSignature.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(metadata.priceSignature), Buffer.from(expected))) return { outcome: "rejected", reason: "Price signature mismatch." };
  const status = String(transaction.status || "");
  if (status === "failed") return { outcome: "failed", reason: transaction.gateway_response || "The payment was not completed." };
  if (status === "reversed") return { outcome: "rejected", reason: "The payment was reversed." };
  if (status !== "success") return { outcome: PENDING.has(status) || !status ? "pending" : "rejected", reason: status ? `Provider status: ${status}.` : "" };
  if (transaction.currency !== "NGN") return { outcome: "rejected", reason: "Amount or currency mismatch." };
  // The price must equal the server-set amount. A customer-paid Paystack fee on top is
  // accepted only when Paystack itself reports it (requested_amount + fees = amount).
  const price = matchPrice(transaction, purchase.amountKobo);
  if (price === "incomplete") return { outcome: "incomplete", reason: "Fee details missing from the provider event." };
  if (price !== "match") return { outcome: "rejected", reason: "Amount or currency mismatch." };
  if (String(transaction.customer?.email || "").toLowerCase() !== purchase.email) return { outcome: "rejected", reason: "Customer mismatch." };
  return { outcome: "success" };
}

async function settle(purchase, transaction, via) {
  if (purchase.status !== "initialized") return purchase;
  const client = paystack();
  let verdict = assess(purchase, transaction, client.secret(), client.mode());
  // A webhook without fee details is confirmed against Paystack's verify API before deciding.
  if (verdict.outcome === "incomplete" && via === "webhook") {
    transaction = await client.verify(purchase.reference);
    verdict = assess(purchase, transaction, client.secret(), client.mode());
  }
  if (verdict.outcome === "incomplete") verdict = { outcome: "rejected", reason: "Amount or currency mismatch." };
  const now = new Date();
  if (verdict.outcome === "pending") {
    return (await EventPurchase.findOneAndUpdate({ _id: purchase._id, status: "initialized" },
      { $set: { providerStatus: String(transaction?.status || "pending"), lastCheckedAt: now } }, { returnDocument: "after" })) || EventPurchase.findById(purchase._id);
  }
  if (verdict.outcome !== "success") {
    if (verdict.outcome === "rejected") console.warn(`[EVENT PAYMENT] Rejected ${purchase.reference}: ${verdict.reason}`);
    return (await EventPurchase.findOneAndUpdate({ _id: purchase._id, status: "initialized" },
      { $set: { status: verdict.outcome, providerStatus: String(transaction?.status || ""), failureReason: verdict.reason, lastCheckedAt: now } }, { returnDocument: "after" })) || EventPurchase.findById(purchase._id);
  }
  // Activation: purchase transition and entitlement creation commit together.
  // Concurrent verify + webhook deliveries race on the purchase document; the
  // loser sees a non-initialized purchase and returns it unchanged.
  await mongoose.connection.transaction(async (session) => {
    const current = await EventPurchase.findOne({ _id: purchase._id, status: "initialized" }).session(session);
    if (!current) return;
    const workspace = await EventWorkspace.findOne({ _id: purchase.workspaceId, ownerUserId: purchase.userId, dataSource: "workspace" }).session(session);
    const owner = await User.exists({ _id: purchase.userId, role: "user" }).session(session);
    const existing = await EventEntitlement.findOne({ workspaceId: purchase.workspaceId }).session(session);
    current.paidAt = transaction.paid_at ? new Date(transaction.paid_at) : now;
    current.providerStatus = "success";
    current.providerTransactionId = transaction.id ? String(transaction.id) : undefined;
    current.activatedVia = via;
    const charge = splitCharge(transaction);
    current.paidAmountKobo = transaction.amount;
    current.customerFeeKobo = charge.status === "ok" ? charge.feeKobo : 0;
    current.lastCheckedAt = now;
    if (!workspace || !owner || existing) {
      // Paid, but this event is already active (or gone). Never move it to
      // another event; keep it for manual review. No refund rule is implied.
      current.status = "duplicate";
      current.failureReason = existing ? "Event already active from another payment. Needs manual review." : "Event no longer available. Needs manual review.";
      await current.save({ session });
      return;
    }
    current.status = "success";
    await current.save({ session });
    await EventEntitlement.create([{ workspaceId: purchase.workspaceId, userId: purchase.userId, tier: purchase.tier, purchaseId: purchase._id,
      reference: purchase.reference, pricingVersion: purchase.pricingVersion, activatedAt: now }], { session });
  }, TRANSACTION);
  const settled = await EventPurchase.findById(purchase._id);
  if (settled.status === "duplicate") console.warn(`[EVENT PAYMENT] Duplicate paid purchase ${settled.reference} for workspace ${settled.workspaceId}; needs manual review.`);
  return settled;
}

async function verify(accountId, id, reference) {
  await ready(accountId, id);
  if (typeof reference !== "string" || !/^vowlink-event-[0-9a-f-]{36}$/.test(reference)) throw fail(404, "Payment not found.");
  // Owner + event scoped: another account or another event cannot claim it.
  const purchase = await EventPurchase.findOne({ reference, workspaceId: id, userId: accountId });
  if (!purchase) throw fail(404, "Payment not found.");
  let settled = purchase;
  if (purchase.status === "initialized") settled = await settle(purchase, await paystack().verify(reference), "verify");
  const event = await ready(accountId, id);
  return { purchase: purchaseView(settled), plan: require("./workspaceInvitations").planSummary(event) };
}

// Called from the signed Paystack webhook. Returns true when handled.
async function applyWebhook(data) {
  if (data?.metadata?.paymentType !== PAYMENT_TYPE) return false;
  const purchase = typeof data.reference === "string" && await EventPurchase.findOne({ reference: data.reference });
  if (!purchase) { console.warn("[EVENT PAYMENT] Webhook for unknown event purchase reference"); return true; }
  await settle(purchase, data, "webhook");
  return true;
}
module.exports = { planOverview, initialize, verify, applyWebhook, assess, PAYMENT_TYPE };
