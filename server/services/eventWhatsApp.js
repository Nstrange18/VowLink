const crypto = require("node:crypto");
const mongoose = require("mongoose");
const User = require("../models/User");
const WorkspaceInvitation = require("../models/WorkspaceInvitation");
const WhatsAppEventBatch = require("../models/WhatsAppEventBatch");
const WhatsAppEventSend = require("../models/WhatsAppEventSend");
const WhatsAppPackCheckout = require("../models/WhatsAppPackCheckout");
const WhatsAppOptOut = require("../models/WhatsAppOptOut");
const { featureAccess, requireFeature } = require("../utils/workspaceFeatures");
const { invitationsEnabled } = require("../utils/eventInvitationContracts");
const { normalizeWhatsAppPhone } = require("../utils/whatsappCloud");
const { classifyDeliveryFailure, failureMessages } = require("../utils/whatsappDelivery");
const {
  applyWhatsAppSendPackPurchase, getEventWhatsAppUsage, getPhoneHash, getWhatsAppSendPack, getWhatsAppSendPacks,
  releaseEventWhatsAppCredits, reserveEventWhatsAppCredits, WALLET_FIELDS,
} = require("../utils/whatsappCredits");
const { buildEventTemplatePayload, eventTemplateStatus, eventTransport, templateText, TEMPLATE_BUTTON, TEMPLATE_FOOTER, transportMode } = require("../utils/eventWhatsAppTransport");
const { paystack } = require("./paystackClient");
const { matchPrice } = require("../utils/paystackAmount");

// WhatsApp One-Send for event workspaces (Milestone 3).
//
// Reuses the legacy pieces: the account credit wallet (User.whatsappCloud*
// fields), the send packs and their prices, WhatsAppSendPackPurchase for
// exactly-once credit, phone normalization, the Cloud API sender, delivery
// failure wording and the signed Meta webhook. What is new is scoped to the
// event: Pro gating per event, batches with an idempotency key, per-guest
// claims and per-message credit states.
const fail = (status, message, code, extra) => Object.assign(new Error(message), { status, code, ...extra });
const ready = (accountId, id) => require("./workspaceInvitations").ready(accountId, id);
const site = () => (process.env.PUBLIC_SITE_URL || process.env.CLIENT_URL || process.env.FRONTEND_URL || "https://vowlink.co").replace(/\/+$/, "");
const MAX_BATCH = 100;
// A guest in one of these states already has a message on its way (or an
// unknown outcome) and cannot be sent again; failed and undelivered can.
const ACTIVE = ["pending", "dispatching", "accepted", "sent", "delivered", "read", "unknown"];
const RESENDABLE = ["failed", "undelivered"];
const RANK = { accepted: 1, sent: 2, delivered: 3, read: 4 };
const STALE_MS = 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PUBLIC_FAILURE = {
  rejected: "WhatsApp could not accept this message. Check the number, then try again.",
  unknown: "WhatsApp did not confirm this message. It is not resent automatically and its credit stays on hold. Check with the guest before sending again.",
  removed: "This guest was removed before the message was sent.",
};

// Strict validation on top of the legacy normalizer: international length, and
// Nigerian mobile numbers must look like one.
function checkPhone(raw) {
  if (!String(raw || "").trim()) return { reason: "no_phone" };
  const phone = normalizeWhatsAppPhone(raw);
  if (!phone || phone.length < 10 || phone.length > 15 || /^0/.test(phone)) return { reason: "invalid_phone" };
  if (phone.startsWith("234") && !/^234[789][01]\d{8}$/.test(phone)) return { reason: "invalid_phone" };
  return { phone };
}

// What the guest is invited to, finishing the approved "Hello <guest>, ..." line.
const bare = (value) => String(value || "").trim().replace(/[.\s]+$/, "");
function occasion(event) {
  const title = bare(event.shared?.title);
  if (event.type === "wedding") {
    const couple = [event.wedding?.partner1Name, event.wedding?.partner2Name].map(bare).filter(Boolean).join(" and ");
    if (couple) return `you are specially invited to celebrate the wedding of ${couple}`;
  }
  if (event.type === "birthday") {
    const honoree = bare(event.birthday?.honoreeName);
    if (honoree) return `you are specially invited to celebrate the birthday of ${honoree}`;
  }
  const host = bare(event.host?.hostName);
  return `you are specially invited to ${title || "our event"}${host && !title.toLowerCase().includes(host.toLowerCase()) ? `, hosted by ${host}` : ""}`;
}
function inviteMessage(event) {
  const shared = event.shared || {};
  let when = "";
  const date = shared.eventDate ? new Date(`${String(shared.eventDate).slice(0, 10)}T00:00:00Z`) : null;
  if (date && !Number.isNaN(date.getTime())) {
    when = ` on ${date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}`;
    if (shared.startTime) {
      const [h, m] = shared.startTime.split(":").map(Number);
      when += ` at ${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
    }
  }
  const place = shared.locationState === "specified" && bare(shared.locationName);
  const where = shared.format === "virtual" ? "This is an online event." : place ? `Venue: ${place}${shared.format === "hybrid" ? ", and online" : ""}.` : "Venue to be announced.";
  return `${occasion(event)}${when}. ${where}`;
}
const messageContext = (event) => ({ message: inviteMessage(event), photoUrl: event.invitationSettings?.photo?.url || "" });

async function optedOutHashes(hashes) {
  if (!hashes.length) return new Set();
  return new Set((await WhatsAppOptOut.find({ phoneHash: { $in: hashes } }).select("phoneHash").lean()).map((item) => item.phoneHash));
}
// What One-Send can do for one guest right now.
function eligibility(guest, check, globalOptOuts) {
  const current = guest.whatsappCloud?.status || null;
  if (current && ACTIVE.includes(current)) return "already_sent";
  if (check.reason) return check.reason;
  if (guest.whatsappOptOutAt || globalOptOuts.has(getPhoneHash(check.phone))) return "opted_out";
  return "ready";
}

const batchView = async (batch) => {
  const sends = await WhatsAppEventSend.find({ batchId: batch._id }).sort({ createdAt: 1 }).lean();
  const counts = { total: sends.length, pending: 0, accepted: 0, sent: 0, delivered: 0, read: 0, failed: 0, undelivered: 0, unknown: 0, skipped: 0 };
  const credits = { reserved: 0, consumed: 0, refunded: 0 };
  for (const send of sends) {
    counts[send.status === "dispatching" ? "pending" : send.status] += 1;
    if (credits[send.creditState] !== undefined) credits[send.creditState] += 1;
  }
  return { id: String(batch._id), status: batch.status, rejectionReason: batch.rejectionReason || "", transport: batch.transport, createdAt: batch.createdAt,
    completedAt: batch.completedAt || null, requested: batch.requested, counts, credits,
    sends: sends.map((send) => ({ id: String(send._id), guestId: String(send.guestId), guestName: send.guestName, phoneLast4: send.phoneLast4,
      status: send.status, skipReason: send.skipReason || "", failureReason: send.failureReason || "", creditState: send.creditState,
      acceptedAt: send.acceptedAt || null, deliveredAt: send.deliveredAt || null, readAt: send.readAt || null, failedAt: send.failedAt || null })) };
};

async function walletUsage(accountId) {
  return getEventWhatsAppUsage(await User.findById(accountId).select(WALLET_FIELDS).lean() || {});
}

async function overview(accountId, id) {
  const event = await ready(accountId, id);
  await recoverStale(id);
  const access = featureAccess(event, "whatsappCloud");
  const template = eventTemplateStatus();
  const context = messageContext(event);
  const base = { access, transport: transportMode(), template: { name: template.name, approved: template.approved },
    published: Boolean(event.invitationSettings?.published), publicationEnabled: invitationsEnabled(), packs: getWhatsAppSendPacks(),
    checkoutConfigured: paystack().configured(), usage: await walletUsage(accountId),
    preview: { ...context, text: templateText({ guestName: "{guest}", ...context }), buttonLabel: TEMPLATE_BUTTON, footer: TEMPLATE_FOOTER } };
  if (!access.available) return { ...base, guests: [], batches: [] };
  const guests = await WorkspaceInvitation.find({ workspaceId: id, userId: accountId, revokedAt: null })
    .select("guestName category group phoneNumber whatsappCloud whatsappOptOutAt createdAt").sort({ createdAt: 1 }).lean();
  const checks = guests.map((guest) => checkPhone(guest.phoneNumber));
  const optOuts = await optedOutHashes(checks.filter((check) => check.phone).map((check) => getPhoneHash(check.phone)));
  const batches = await WhatsAppEventBatch.find({ workspaceId: id, userId: accountId, status: { $ne: "preparing" } }).sort({ createdAt: -1 }).limit(10);
  return { ...base,
    guests: guests.map((guest, index) => ({ id: String(guest._id), guestName: guest.guestName, category: guest.category || "", group: guest.group || "",
      phoneLast4: checks[index].phone ? checks[index].phone.slice(-4) : "", eligibility: eligibility(guest, checks[index], optOuts),
      whatsappStatus: guest.whatsappCloud?.status || null, optedOut: Boolean(guest.whatsappOptOutAt) })),
    batches: await Promise.all(batches.map(async (batch) => { const view = await batchView(batch); delete view.sends; return view; })) };
}

async function setOptOut(accountId, id, guestId, input) {
  if (!input || typeof input !== "object" || Object.keys(input).some((key) => key !== "optedOut") || typeof input.optedOut !== "boolean") throw fail(400, "Choose whether this guest receives WhatsApp messages.");
  await ready(accountId, id);
  if (!mongoose.isValidObjectId(guestId)) throw fail(404, "Guest not found.");
  const guest = await WorkspaceInvitation.findOneAndUpdate({ _id: guestId, workspaceId: id, userId: accountId, revokedAt: null },
    { $set: { whatsappOptOutAt: input.optedOut ? new Date() : null } }, { returnDocument: "after" });
  if (!guest) throw fail(404, "Guest not found.");
  return { id: String(guest._id), optedOut: Boolean(guest.whatsappOptOutAt) };
}

function parseBatchInput(input) {
  if (!input || typeof input !== "object" || Object.keys(input).some((key) => !["guestIds", "idempotencyKey", "consent"].includes(key))) throw fail(400, "Choose guests to send to.");
  if (typeof input.idempotencyKey !== "string" || !UUID.test(input.idempotencyKey)) throw fail(400, "Refresh the page and try again.");
  if (input.consent !== true) throw fail(400, "Confirm that these guests agreed to receive WhatsApp messages from you.", "CONSENT_REQUIRED");
  if (!Array.isArray(input.guestIds) || input.guestIds.length === 0) throw fail(400, "Select at least one guest to send to.", "EMPTY_SELECTION");
  const ids = [...new Set(input.guestIds.map(String))];
  if (ids.length > MAX_BATCH) throw fail(400, `Send to at most ${MAX_BATCH} guests at a time.`);
  if (ids.some((guestId) => !mongoose.isValidObjectId(guestId))) throw fail(400, "One of the selected guests was not found. Refresh and try again.");
  return { ids, key: input.idempotencyKey.toLowerCase() };
}

const SKIP_WORDS = { no_phone: "no WhatsApp number", invalid_phone: "an invalid number", opted_out: "opted out", already_sent: "already sent", not_found: "not found" };
const skipSummary = (skipped) => Object.entries(skipped.reduce((all, item) => ({ ...all, [item.reason]: (all[item.reason] || 0) + 1 }), {}))
  .map(([reason, count]) => `${count} ${SKIP_WORDS[reason]}`).join(", ");

async function createBatch(accountId, id, input) {
  const event = await ready(accountId, id);
  requireFeature(event, "whatsappCloud");
  const { ids, key } = parseBatchInput(input);
  if (!event.invitationSettings?.published || !invitationsEnabled()) throw fail(409, "Publish this event's invitation first, so every message has a working guest link.", "NOT_PUBLISHED");
  const transport = eventTransport();
  if (!transport) throw fail(503, "One-Send for events is not switched on yet. Nothing was sent or charged. Manual WhatsApp sharing still works.", "TRANSPORT_UNAVAILABLE");
  const replay = await WhatsAppEventBatch.findOne({ workspaceId: id, idempotencyKey: key, userId: accountId });
  if (replay) return { replay: true, batch: await batchView(replay), usage: await walletUsage(accountId) };
  let batch;
  try {
    batch = await WhatsAppEventBatch.create({ workspaceId: id, userId: accountId, idempotencyKey: key, requested: ids.length, transport: transport.mode,
      templateName: eventTemplateStatus().name, consentConfirmedAt: new Date(), heartbeatAt: new Date() });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const existing = await WhatsAppEventBatch.findOne({ workspaceId: id, idempotencyKey: key, userId: accountId });
    if (!existing) throw fail(409, "Refresh the page and try again.");
    return { replay: true, batch: await batchView(existing), usage: await walletUsage(accountId) };
  }

  // Classify, then claim each eligible guest with a conditional update so a
  // parallel batch for the same guest cannot also claim it.
  const guests = await WorkspaceInvitation.find({ _id: { $in: ids }, workspaceId: id, userId: accountId, revokedAt: null })
    .select("guestName phoneNumber whatsappCloud whatsappOptOutAt").lean();
  const byId = new Map(guests.map((guest) => [String(guest._id), guest]));
  const checks = new Map(guests.map((guest) => [String(guest._id), checkPhone(guest.phoneNumber)]));
  const optOuts = await optedOutHashes([...checks.values()].filter((check) => check.phone).map((check) => getPhoneHash(check.phone)));
  const skipped = [], claimed = [];
  for (const guestId of ids) {
    const guest = byId.get(guestId);
    if (!guest) { skipped.push({ guestId, reason: "not_found" }); continue; }
    const check = checks.get(guestId);
    const state = eligibility(guest, check, optOuts);
    if (state !== "ready") { skipped.push({ guestId, guest, check, reason: state }); continue; }
    const before = await WorkspaceInvitation.findOneAndUpdate({ _id: guestId, workspaceId: id, userId: accountId, revokedAt: null, whatsappOptOutAt: null,
      $or: [{ "whatsappCloud.status": { $exists: false } }, { "whatsappCloud.status": { $in: RESENDABLE } }] },
    { $set: { whatsappCloud: { status: "pending", batchId: batch._id, updatedAt: new Date() } } }, { returnDocument: "before" });
    if (!before) skipped.push({ guestId, guest, check, reason: "already_sent" });
    else claimed.push({ guestId, guest, check, previous: before.whatsappCloud || null });
  }
  const releaseClaims = () => Promise.all(claimed.map((item) => WorkspaceInvitation.updateOne({ _id: item.guestId, "whatsappCloud.batchId": batch._id },
    item.previous ? { $set: { whatsappCloud: item.previous } } : { $unset: { whatsappCloud: 1 } })));
  const reject = async (reason, error) => {
    await releaseClaims();
    await WhatsAppEventBatch.updateOne({ _id: batch._id }, { $set: { status: "rejected", rejectionReason: reason, completedAt: new Date() } });
    throw error;
  };
  if (!claimed.length) {
    await reject("no_eligible_guests", fail(400, `None of the selected guests can receive a WhatsApp invitation (${skipSummary(skipped)}). Nothing was sent or charged.`, "NO_ELIGIBLE_GUESTS"));
  }
  const reservation = await reserveEventWhatsAppCredits(accountId, claimed.length);
  if (!reservation.reserved) {
    await reject("insufficient_credits", fail(402, `You need ${claimed.length} WhatsApp credit${claimed.length === 1 ? "" : "s"} for this send and have ${reservation.usage.remaining}. Buy a send pack to continue. Nothing was sent or charged.`,
      "INSUFFICIENT_CREDITS", { details: { needed: claimed.length, usage: reservation.usage } }));
  }
  await WhatsAppEventBatch.updateOne({ _id: batch._id }, { $set: { creditsReserved: claimed.length, creditPool: reservation.pool } });
  try {
    const row = (item, extra) => ({ batchId: batch._id, workspaceId: id, userId: accountId, guestId: item.guestId, guestName: item.guest?.guestName || "Guest",
      phoneHash: item.check?.phone ? getPhoneHash(item.check.phone) : "", phoneLast4: item.check?.phone ? item.check.phone.slice(-4) : "", ...extra });
    await WhatsAppEventSend.insertMany([...claimed.map((item) => row(item, { status: "pending", creditState: "reserved", creditPool: reservation.pool })),
      ...skipped.map((item) => row(item, { status: "skipped", skipReason: item.reason, creditState: "none" }))]);
  } catch (error) {
    await WhatsAppEventSend.deleteMany({ batchId: batch._id });
    await releaseEventWhatsAppCredits(accountId, claimed.length, undefined, reservation.pool);
    await reject("could_not_prepare", error);
  }
  await WhatsAppEventBatch.updateOne({ _id: batch._id }, { $set: { status: "processing", heartbeatAt: new Date() } });
  setImmediate(() => processBatch(batch._id).catch((error) => console.error("[EVENT WHATSAPP] Batch processing stopped:", error.name, error.code || "")));
  return { replay: false, batch: await batchView(await WhatsAppEventBatch.findById(batch._id)), usage: reservation.usage };
}

const running = new Set();
const mirror = (send, status) => WorkspaceInvitation.updateOne({ _id: send.guestId, "whatsappCloud.batchId": send.batchId },
  { $set: { "whatsappCloud.status": status, "whatsappCloud.sendId": send._id, "whatsappCloud.updatedAt": new Date() } });

async function refundOnce(send, nextFields) {
  const settled = await WhatsAppEventSend.findOneAndUpdate({ _id: send._id, creditState: { $in: ["reserved", "consumed"] } },
    { $set: { ...nextFields, creditState: "refunded", creditSettledAt: new Date() } }, { returnDocument: "after" });
  if (settled) await releaseEventWhatsAppCredits(send.userId, 1, undefined, settled.creditPool);
  return settled;
}

// Sends every pending message of a batch, one claim at a time. Each send moves
// pending -> dispatching before the provider call, so two processors (or a
// resumed one) can never dispatch the same message twice.
async function processBatch(batchId) {
  const key = String(batchId);
  if (running.has(key)) return;
  running.add(key);
  try {
    const batch = await WhatsAppEventBatch.findById(batchId);
    if (!batch || batch.status !== "processing") return;
    const event = await require("../models/EventWorkspace").findById(batch.workspaceId).lean();
    const context = event ? messageContext(event) : null;
    const transport = eventTransport();
    for (;;) {
      const send = await WhatsAppEventSend.findOneAndUpdate({ batchId, status: "pending" }, { $set: { status: "dispatching", attemptedAt: new Date() } }, { returnDocument: "after", sort: { createdAt: 1 } });
      if (!send) break;
      await WhatsAppEventBatch.updateOne({ _id: batchId }, { $set: { heartbeatAt: new Date() } });
      const guest = await WorkspaceInvitation.findOne({ _id: send.guestId, workspaceId: batch.workspaceId, userId: batch.userId, revokedAt: null }).select("guestName phoneNumber slug").lean();
      const check = guest ? checkPhone(guest.phoneNumber) : {};
      if (!guest || !check.phone || !context || !transport || transport.mode !== batch.transport) {
        await refundOnce(send, { status: "failed", failedAt: new Date(), failureReason: guest ? PUBLIC_FAILURE.rejected : PUBLIC_FAILURE.removed });
        if (guest) await mirror(send, "failed");
        continue;
      }
      let result;
      try {
        const payload = buildEventTemplatePayload({ to: check.phone, guestName: guest.guestName, token: guest.slug, ...context });
        result = await transport.send(payload, [check.phone, guest.phoneNumber, guest.guestName, guest.slug, context.message, context.photoUrl]);
      } catch (error) {
        if (error.deliveryUnknown) {
          await WhatsAppEventSend.updateOne({ _id: send._id, status: "dispatching" }, { $set: { status: "unknown", failureReason: PUBLIC_FAILURE.unknown } });
          await mirror(send, "unknown");
        } else {
          await refundOnce(send, { status: "failed", failedAt: new Date(), failureReason: PUBLIC_FAILURE.rejected });
          await mirror(send, "failed");
        }
        continue;
      }
      await WhatsAppEventSend.updateOne({ _id: send._id, status: "dispatching" },
        { $set: { status: "accepted", messageId: result.messageId, acceptedAt: new Date(), creditState: "consumed", creditSettledAt: new Date() } });
      await mirror(send, "accepted");
      // Simulated delivery reports go through the same handler as Meta's webhook.
      for (const step of result.statusPlan || []) {
        setTimeout(() => applyProviderStatus(result.messageId, step.status, step.failureReason).catch(() => {}), step.delay).unref?.();
      }
    }
    await WhatsAppEventBatch.updateOne({ _id: batchId, status: "processing" }, { $set: { status: "completed", completedAt: new Date() } });
  } finally {
    running.delete(key);
  }
}

// Recovers batches whose server stopped mid-way. Messages that never left are
// resumed; a message caught mid-dispatch becomes "unknown" (never resent).
async function recoverStale(workspaceId) {
  const cutoff = new Date(Date.now() - STALE_MS);
  const stale = await WhatsAppEventBatch.find({ workspaceId, status: { $in: ["processing", "preparing"] }, heartbeatAt: { $lt: cutoff } });
  for (const batch of stale) {
    if (running.has(String(batch._id))) continue;
    if (batch.status === "preparing") {
      const prepared = await WhatsAppEventSend.countDocuments({ batchId: batch._id });
      if (!prepared) {
        await WorkspaceInvitation.updateMany({ workspaceId, "whatsappCloud.batchId": batch._id, "whatsappCloud.status": "pending" }, { $unset: { whatsappCloud: 1 } });
        const claimed = await WhatsAppEventBatch.findOneAndUpdate({ _id: batch._id, status: "preparing" }, { $set: { status: "rejected", rejectionReason: "interrupted", completedAt: new Date() } });
        if (claimed?.creditsReserved) await releaseEventWhatsAppCredits(batch.userId, claimed.creditsReserved, undefined, claimed.creditPool);
        continue;
      }
      await WhatsAppEventBatch.updateOne({ _id: batch._id, status: "preparing" }, { $set: { status: "processing" } });
    }
    const interrupted = await WhatsAppEventSend.find({ batchId: batch._id, status: "dispatching" });
    for (const send of interrupted) {
      await WhatsAppEventSend.updateOne({ _id: send._id, status: "dispatching" }, { $set: { status: "unknown", failureReason: PUBLIC_FAILURE.unknown } });
      await mirror(send, "unknown");
    }
    await WhatsAppEventBatch.updateOne({ _id: batch._id }, { $set: { heartbeatAt: new Date() } });
    setImmediate(() => processBatch(batch._id).catch(() => {}));
  }
}

async function listBatches(accountId, id) {
  await ready(accountId, id);
  await recoverStale(id);
  const batches = await WhatsAppEventBatch.find({ workspaceId: id, userId: accountId, status: { $ne: "preparing" } }).sort({ createdAt: -1 }).limit(20);
  return { batches: await Promise.all(batches.map(async (batch) => { const view = await batchView(batch); delete view.sends; return view; })) };
}
async function getBatch(accountId, id, batchId) {
  await ready(accountId, id);
  if (!mongoose.isValidObjectId(batchId)) throw fail(404, "Send not found.");
  await recoverStale(id);
  const batch = await WhatsAppEventBatch.findOne({ _id: batchId, workspaceId: id, userId: accountId });
  if (!batch) throw fail(404, "Send not found.");
  return { batch: await batchView(batch), usage: await walletUsage(accountId) };
}

// Delivery report from Meta (or the simulated transport). Statuses only move
// forward; "failed" after acceptance means undelivered and returns the credit.
async function applyProviderStatus(messageId, status, failureReason = "") {
  if (typeof messageId !== "string" || !messageId) return false;
  const send = await WhatsAppEventSend.findOne({ messageId });
  if (!send) return false;
  const now = new Date();
  if (RANK[status]) {
    const lower = Object.keys(RANK).filter((key) => RANK[key] < RANK[status]);
    const updated = await WhatsAppEventSend.findOneAndUpdate({ _id: send._id, status: { $in: lower } }, { $set: { status, [`${status}At`]: now } }, { returnDocument: "after" });
    if (updated) await mirror(updated, status);
    return true;
  }
  if (status === "failed") {
    const reason = failureMessages[classifyDeliveryFailure(failureReason)];
    const updated = await WhatsAppEventSend.findOneAndUpdate({ _id: send._id, status: { $in: ["accepted", "sent"] } },
      { $set: { status: "undelivered", failedAt: now, failureReason: reason } }, { returnDocument: "after" });
    if (updated) { await refundOnce(updated, {}); await mirror(updated, "undelivered"); }
    return true;
  }
  return true;
}

// Incoming reply on the business number. STOP-style replies record a global
// opt-out by keyed hash (the number itself is not stored).
const STOP_WORDS = /^\s*(stop|unsubscribe|opt[\s-]?out|stop invitations)\s*[.!]?\s*$/i;
async function recordReplyOptOut(message) {
  const text = message?.text?.body || message?.button?.text || message?.interactive?.button_reply?.title || "";
  if (!STOP_WORDS.test(String(text))) return false;
  const phone = normalizeWhatsAppPhone(message.from);
  if (!phone) return false;
  await WhatsAppOptOut.updateOne({ phoneHash: getPhoneHash(phone) }, { $setOnInsert: { source: "reply", optedOutAt: new Date() } }, { upsert: true });
  return true;
}

// --- Send-pack checkout from an event workspace (existing packs and prices) ---
const PACK_REFERENCE = /^vowlink-wa-[0-9a-f-]{36}$/;
const packSignature = (secret, checkout) => crypto.createHmac("sha256", secret).update(JSON.stringify(["whatsapp_send_pack", String(checkout.workspaceId),
  String(checkout.userId), checkout.email, checkout.reference, checkout.packId, checkout.sends, "NGN", checkout.amountKobo, String(checkout._id)])).digest("hex");

async function initializePack(accountId, id, input) {
  if (!input || typeof input !== "object" || Object.keys(input).some((key) => key !== "packId")) throw fail(400, "Choose a send pack.");
  const pack = getWhatsAppSendPack(input.packId);
  if (!pack) throw fail(400, "Choose a send pack.");
  const event = await ready(accountId, id);
  requireFeature(event, "whatsappCloud");
  const owner = await User.findById(accountId).select("email");
  if (!owner) throw fail(401, "Sign in to continue.");
  const client = paystack();
  const secret = client.secret();
  const checkout = await WhatsAppPackCheckout.create({ reference: `vowlink-wa-${crypto.randomUUID()}`, userId: accountId, workspaceId: id, packId: pack.id,
    sends: pack.sends, amountKobo: pack.priceInNgn * 100, email: owner.email.toLowerCase() });
  const metadata = { paymentType: "whatsapp_send_pack", packId: pack.id, userId: String(accountId), workspaceId: String(id), checkoutId: String(checkout._id),
    priceSignature: packSignature(secret, checkout) };
  try {
    const started = await client.initialize({ email: checkout.email, amount: checkout.amountKobo, reference: checkout.reference, metadata,
      callbackUrl: `${site()}/events/${id}/whatsapp` });
    return { reference: checkout.reference, authorizationUrl: started.authorizationUrl, amountNgn: pack.priceInNgn, sends: pack.sends, packId: pack.id };
  } catch (error) {
    await WhatsAppPackCheckout.updateOne({ _id: checkout._id, status: "initialized" }, { $set: { status: "failed", failureReason: "Checkout could not be started." } });
    throw error.status ? error : fail(502, "Could not start checkout. Nothing has been charged. Please retry.");
  }
}

function assessPack(checkout, transaction, secret, expectedMode) {
  const metadata = transaction?.metadata || {};
  if (!transaction || transaction.reference !== checkout.reference) return { outcome: "rejected", reason: "Reference mismatch." };
  if (transaction.domain && transaction.domain !== expectedMode) return { outcome: "rejected", reason: "Payment mode mismatch." };
  const expected = packSignature(secret, checkout);
  if (metadata.paymentType !== "whatsapp_send_pack" || metadata.packId !== checkout.packId || metadata.userId !== String(checkout.userId) ||
      metadata.workspaceId !== String(checkout.workspaceId) || metadata.checkoutId !== String(checkout._id) || typeof metadata.priceSignature !== "string" ||
      metadata.priceSignature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(metadata.priceSignature), Buffer.from(expected))) {
    return { outcome: "rejected", reason: "Payment details do not match this send pack." };
  }
  const status = String(transaction.status || "");
  if (status === "failed") return { outcome: "failed", reason: transaction.gateway_response || "The payment was not completed." };
  if (status !== "success") return { outcome: status === "reversed" ? "rejected" : "pending", reason: status };
  if (transaction.currency !== "NGN" || matchPrice(transaction, checkout.amountKobo) !== "match") return { outcome: "rejected", reason: "Amount or currency mismatch." };
  if (String(transaction.customer?.email || "").toLowerCase() !== checkout.email) return { outcome: "rejected", reason: "Customer mismatch." };
  return { outcome: "success" };
}

// A declined card can be retried on the same Paystack checkout, so "failed" is not final.
const UNSETTLED_PACK = ["initialized", "failed"];
async function settlePack(checkout, transaction) {
  if (!UNSETTLED_PACK.includes(checkout.status)) return { checkout, added: false };
  const client = paystack();
  // A webhook can arrive without fee details; confirm those with Paystack before deciding.
  if (transaction?.status === "success" && matchPrice(transaction, checkout.amountKobo) === "incomplete") transaction = await client.verify(checkout.reference);
  const verdict = assessPack(checkout, transaction, client.secret(), client.mode());
  if (verdict.outcome === "pending") {
    await WhatsAppPackCheckout.updateOne({ _id: checkout._id, status: "initialized" }, { $set: { providerStatus: String(transaction?.status || "pending") } });
    return { checkout: await WhatsAppPackCheckout.findById(checkout._id), added: false };
  }
  if (verdict.outcome !== "success") {
    if (verdict.outcome === "rejected") console.warn("[EVENT WHATSAPP] Send-pack payment rejected:", verdict.reason);
    await WhatsAppPackCheckout.updateOne({ _id: checkout._id, status: { $in: UNSETTLED_PACK } },
      { $set: { status: verdict.outcome === "failed" ? "failed" : "rejected", providerStatus: String(transaction?.status || ""), failureReason: verdict.reason } });
    return { checkout: await WhatsAppPackCheckout.findById(checkout._id), added: false };
  }
  // Credit first (exactly once by the purchase's unique reference), then mark
  // the checkout, so a crash between the two can only repeat a no-op.
  const { alreadyApplied } = await applyWhatsAppSendPackPurchase({ userId: checkout.userId, reference: checkout.reference,
    pack: getWhatsAppSendPack(checkout.packId), workspaceId: checkout.workspaceId });
  await WhatsAppPackCheckout.updateOne({ _id: checkout._id, status: { $in: UNSETTLED_PACK } },
    { $set: { status: "success", failureReason: "", providerStatus: "success", paidAt: transaction.paid_at ? new Date(transaction.paid_at) : new Date() } });
  return { checkout: await WhatsAppPackCheckout.findById(checkout._id), added: !alreadyApplied };
}

async function verifyPack(accountId, id, reference) {
  await ready(accountId, id);
  if (typeof reference !== "string" || !PACK_REFERENCE.test(reference)) throw fail(404, "Payment not found.");
  const checkout = await WhatsAppPackCheckout.findOne({ reference, workspaceId: id, userId: accountId });
  if (!checkout) throw fail(404, "Payment not found.");
  let result = { checkout, added: false };
  if (checkout.status === "initialized") result = await settlePack(checkout, await paystack().verify(reference));
  else if (checkout.status === "failed") {
    const transaction = await paystack().verify(reference).catch(() => null);
    if (transaction?.status === "success") result = await settlePack(checkout, transaction);
  }
  return { status: result.checkout.status, sends: result.checkout.sends, added: result.added, usage: await walletUsage(accountId) };
}

// Signed Paystack webhook for checkouts started here. Returns true when handled.
async function applyPackWebhook(data) {
  if (data?.metadata?.paymentType !== "whatsapp_send_pack" || !data.metadata.checkoutId) return false;
  const checkout = typeof data.reference === "string" && await WhatsAppPackCheckout.findOne({ reference: data.reference });
  if (!checkout) { console.warn("[EVENT WHATSAPP] Webhook for unknown send-pack reference"); return true; }
  await settlePack(checkout, data);
  return true;
}

module.exports = { overview, setOptOut, createBatch, listBatches, getBatch, processBatch, applyProviderStatus, recordReplyOptOut,
  initializePack, verifyPack, applyPackWebhook, checkPhone, inviteMessage, MAX_BATCH };
