const mongoose = require("mongoose");
const EventPurchase = require("../models/EventPurchase");
const EventEntitlement = require("../models/EventEntitlement");
const EventWorkspace = require("../models/EventWorkspace");
const { planFor } = require("../utils/eventPlans");

// Admin reconciliation for event-plan payments. Nothing here moves money:
// refunds are issued by a person in the Paystack dashboard, then recorded here
// with Paystack's refund reference. Every step is appended to the purchase's
// review trail. Policy: docs/commercial-policies.md.
const REFUND_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const TRANSACTION = { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, readPreference: "primary" };
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });

// What the refund policy says about one purchase. Advisory: a person decides.
function refundEligibility(purchase, workspace, now = new Date()) {
  if (purchase.status === "duplicate") return { eligible: true, basis: "duplicate_charge", note: "Accidental duplicate charge: refund after verifying in Paystack." };
  if (purchase.status === "rejected" && purchase.providerStatus === "success") {
    return { eligible: true, basis: "paid_not_applied", note: "Paystack took the payment but it was not applied: refund, or apply manually after verification." };
  }
  if (purchase.status !== "success") return { eligible: false, basis: "not_paid", note: "No successful payment to refund." };
  if (workspace?.firstPublishedAt) {
    return { eligible: false, basis: "published", note: "The event was published. Outside the standard policy; consider only for a service failure or consumer-rights claim." };
  }
  const paidAt = purchase.paidAt ? new Date(purchase.paidAt).getTime() : NaN;
  if (Number.isFinite(paidAt) && now.getTime() - paidAt <= REFUND_WINDOW_MS) {
    return { eligible: true, basis: "within_7_days_unpublished", note: "Within 7 days and never published." };
  }
  return { eligible: false, basis: "outside_window", note: "More than 7 days since payment. Consider only for a service failure or consumer-rights claim." };
}

const view = (purchase, workspace, now) => ({
  reference: purchase.reference, workspaceId: String(purchase.workspaceId), userId: String(purchase.userId),
  kind: purchase.kind || "activation", fromTier: purchase.fromTier || null, tier: purchase.tier, label: planFor(purchase.tier)?.label,
  amountKobo: purchase.amountKobo, paidAmountKobo: purchase.paidAmountKobo ?? null, status: purchase.status, providerStatus: purchase.providerStatus,
  failureReason: purchase.failureReason, paidAt: purchase.paidAt || null, eventPublished: Boolean(workspace?.firstPublishedAt),
  refund: refundEligibility(purchase, workspace, now), review: purchase.review || null,
});

async function listReviews({ state } = {}) {
  const states = ["open", "refund_approved", "refunded", "closed_no_refund"];
  if (state !== undefined && !states.includes(state)) throw fail(400, "Unknown review state.");
  const purchases = await EventPurchase.find(state ? { "review.state": state } : { "review.state": { $exists: true } })
    .sort({ "review.updatedAt": -1 }).limit(200);
  const workspaces = await EventWorkspace.find({ _id: { $in: purchases.map((p) => p.workspaceId) } }).select("firstPublishedAt").lean();
  const byId = new Map(workspaces.map((w) => [String(w._id), w]));
  const now = new Date();
  return purchases.map((purchase) => view(purchase, byId.get(String(purchase.workspaceId)), now));
}

// Allowed transitions. "open" starts a review on a paid purchase (a refund request).
const TRANSITIONS = {
  open: { from: [undefined, "closed_no_refund"], to: "open" },
  note: { from: ["open", "refund_approved", "refunded", "closed_no_refund"], to: null },
  approve_refund: { from: ["open"], to: "refund_approved" },
  record_refund: { from: ["refund_approved"], to: "refunded" },
  close_no_refund: { from: ["open", "refund_approved"], to: "closed_no_refund" },
};

async function reviewAction(adminId, reference, input) {
  if (!input || typeof input !== "object" || Object.keys(input).some((key) => !["action", "note", "refundReference"].includes(key))) throw fail(400, "Unexpected request fields.");
  const rule = TRANSITIONS[input.action];
  if (!rule) throw fail(400, "Unknown review action.");
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (note.length > 1000) throw fail(400, "Keep the note under 1000 characters.");
  if (["note", "approve_refund", "close_no_refund", "open"].includes(input.action) && !note) throw fail(400, "Add a note explaining this decision.");
  const refundReference = input.action === "record_refund" ? String(input.refundReference || "").trim() : undefined;
  if (input.action === "record_refund" && !/^[A-Za-z0-9_.:-]{3,80}$/.test(refundReference)) throw fail(400, "Enter the Paystack refund reference.");
  if (typeof reference !== "string" || !/^vowlink-event-[0-9a-f-]{36}$/.test(reference)) throw fail(404, "Payment not found.");

  let result;
  await mongoose.connection.transaction(async (session) => {
    const purchase = await EventPurchase.findOne({ reference }).session(session);
    if (!purchase) throw fail(404, "Payment not found.");
    const state = purchase.review?.state;
    if (!rule.from.includes(state)) throw fail(409, `This payment's review is ${state || "not open"}; "${input.action}" is not allowed now.`, "REVIEW_STATE");
    if (input.action === "open" && purchase.status !== "success") throw fail(409, "Only a successful payment can be opened for a refund request.");
    const now = new Date();
    if (input.action === "record_refund") await undoEntitlement(purchase, session);
    const entry = { at: now, by: String(adminId), action: input.action === "open" ? "opened" : input.action, note: note || (refundReference ? `Paystack refund ${refundReference}` : "") };
    if (input.action === "open") {
      purchase.review = { state: "open", openedAt: now, updatedAt: now, entries: [...(purchase.review?.entries || []), entry] };
    } else {
      purchase.review.entries.push(entry);
      purchase.review.updatedAt = now;
      if (rule.to) purchase.review.state = rule.to;
      if (refundReference) purchase.review.refundReference = refundReference;
    }
    if (input.action === "record_refund") purchase.status = "refunded";
    await purchase.save({ session });
    const workspace = await EventWorkspace.findById(purchase.workspaceId).select("firstPublishedAt").session(session).lean();
    result = view(purchase, workspace, now);
  }, TRANSACTION);
  return result;
}

// A refunded payment must stop granting what it paid for. Only the simple, safe
// cases are automatic; anything else needs a person to resolve it first.
async function undoEntitlement(purchase, session) {
  if (purchase.status !== "success") return; // duplicates and rejected payments granted nothing
  const entitlement = await EventEntitlement.findOne({ workspaceId: purchase.workspaceId }).session(session);
  const workspace = await EventWorkspace.findById(purchase.workspaceId).select("firstPublishedAt invitationSettings").session(session);
  if (workspace?.invitationSettings?.published) throw fail(409, "Unpublish this event before recording a refund for its plan.", "EVENT_PUBLISHED");
  if (purchase.kind === "upgrade") {
    const last = entitlement?.upgrades?.[entitlement.upgrades.length - 1];
    if (!entitlement || entitlement.tier !== purchase.tier || last?.reference !== purchase.reference) {
      throw fail(409, "A later plan change exists. Resolve the later payment first.", "REFUND_ORDER");
    }
    entitlement.upgrades.push({ fromTier: purchase.tier, toTier: purchase.fromTier, purchaseId: purchase._id, reference: `refund:${purchase.reference}`,
      pricingVersion: purchase.pricingVersion, at: new Date() });
    entitlement.tier = purchase.fromTier;
    await entitlement.save({ session });
    return;
  }
  if (!entitlement || String(entitlement.purchaseId) !== String(purchase._id)) throw fail(409, "This payment is not the event's active plan. Check the event before recording a refund.", "REFUND_ORDER");
  if (entitlement.tier !== purchase.tier) throw fail(409, "Refund the event's upgrade first.", "REFUND_ORDER");
  await EventEntitlement.deleteOne({ _id: entitlement._id }, { session });
}

module.exports = { refundEligibility, listReviews, reviewAction, REFUND_WINDOW_MS };
