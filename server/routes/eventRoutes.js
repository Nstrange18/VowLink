const express = require("express");
const rateLimit = require("express-rate-limit");
const { protect } = require("../middleware/auth");
const { EVENT_TYPES } = require("../utils/eventContracts");
const { eventAccount, workspacePublic, draftLimit, createEventDraft, editableEvent, saveEventSetup } = require("../services/eventSetup");
const router = express.Router();
const invitations = require("../services/workspaceInvitations");
router.use((req, res, next) => { res.set("Cache-Control", "no-store"); res.vary("Authorization"); next(); });
router.use(protect);
router.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 200, standardHeaders: true, legacyHeaders: false }));
function errorResponse(error, res) {
  if (error.name === "VersionError") return res.status(409).json({ message: "This record changed elsewhere. Reload before saving." });
  if (error.status) return res.status(error.status).json({ message: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) });
  if (["ValidationError", "StrictModeError", "CastError"].includes(error.name)) return res.status(400).json({ message: "Check the highlighted event details.",
    fields: Object.keys(error.errors || {}).map((path) => ({ path, message: error.errors[path].message })) });
  // Name and code only: enough to diagnose, no guest or account details.
  console.error("[EVENTS] Unexpected error:", error.name, error.code || "", error.codeName || "");
  return res.status(500).json({ message: "Could not save event details. Please try again." });
}
const handle = (work, status = 200) => async (req, res) => {
  try { const result = await work(req); if (status === 204) res.status(204).end(); else res.status(status).json(result); } catch (error) { errorResponse(error, res); }
};
// Lifecycle guard (Milestone 6): archived events are read-only until restored;
// cancelled events take no new payments or WhatsApp sends.
router.use("/:id", async (req, res, next) => {
  if (req.method === "GET" || req.path.startsWith("/lifecycle") || !require("mongoose").isValidObjectId(req.params.id)) return next();
  try {
    const event = await require("../models/EventWorkspace").findOne({ _id: req.params.id, ownerUserId: req.user.id }).select("lifecycle").lean();
    if (event?.lifecycle?.archivedAt) return res.status(409).json({ code: "EVENT_ARCHIVED", message: "This event is archived. Restore it before making changes." });
    if (event?.lifecycle?.status === "cancelled" && /^\/(payments|whatsapp\/(batches|packs))/.test(req.path)) return res.status(409).json({ code: "EVENT_CANCELLED", message: "This event is cancelled. Payments and WhatsApp sends are switched off." });
    next();
  } catch (error) { errorResponse(error, res); }
});
// Lifecycle, exports and deletion requests (Milestone 6).
const lifecycle = require("../services/eventLifecycle");
router.get("/:id/lifecycle", handle(req => lifecycle.overview(req.user.id, req.params.id)));
router.put("/:id/lifecycle/status", handle(req => lifecycle.setStatus(req.user.id, req.params.id, req.body)));
router.post("/:id/lifecycle/archive", handle(req => lifecycle.archive(req.user.id, req.params.id)));
router.post("/:id/lifecycle/restore", handle(req => lifecycle.restore(req.user.id, req.params.id)));
router.post("/:id/lifecycle/deletion-request", handle(req => lifecycle.requestDeletion(req.user.id, req.params.id, req.body)));
router.delete("/:id/lifecycle/deletion-request", handle(req => lifecycle.withdrawDeletion(req.user.id, req.params.id)));
router.post("/:id/lifecycle/repeat", handle(req => lifecycle.repeat(req.user.id, req.params.id, req.body), 201));
router.get("/:id/lifecycle/export", async (req, res) => {
  try {
    const data = await lifecycle.exportData(req.user.id, req.params.id);
    res.set("Content-Disposition", `attachment; filename="vowlink-event-${data.event.id}.json"`);
    res.json(data);
  } catch (error) { errorResponse(error, res); }
});
// Event plans (Phase 4C). Prices are server-authoritative (planPricing.js).
router.get("/plans", (req, res) => {
  const { catalog, PRICING_VERSION } = require("../utils/eventPlans");
  res.json({ plans: catalog(), pricingVersion: PRICING_VERSION, currency: "NGN", checkoutConfigured: require("../services/paystackClient").paystack().configured() });
});
router.get("/", async (req, res) => {
  try {
    const account = await eventAccount(req.user.id);
    const workspaces = await require("../models/EventWorkspace").find({ ownerUserId: account._id, dataSource: "workspace" }).sort({ updatedAt: -1 });
    // Read-only portfolio summary (plan, publication, guest and reply counts).
    const ids = workspaces.map(item => item._id);
    const [entitlements, guestCounts, replies] = await Promise.all([
      require("../models/EventEntitlement").find({ workspaceId: { $in: ids }, userId: account._id }).select("workspaceId tier").lean(),
      require("../models/WorkspaceInvitation").aggregate([{ $match: { workspaceId: { $in: ids }, userId: account._id, revokedAt: null } }, { $group: { _id: "$workspaceId", guests: { $sum: 1 }, invited: { $sum: "$allowedGuests" }, ids: { $push: "$_id" } } }]),
      require("../models/RSVP").aggregate([{ $match: { workspaceId: { $in: ids } } }, { $sort: { currentKey: -1, updatedAt: -1 } }, { $group: { _id: "$invitationId", workspaceId: { $first: "$workspaceId" }, attending: { $first: "$attending" }, people: { $first: "$numberOfGuests" } } }]),
    ]);
    const { planFor } = require("../utils/eventPlans");
    const summaries = new Map(ids.map(id => [String(id), { plan: null, guests: 0, invited: 0, replied: 0, attending: 0 }]));
    for (const item of entitlements) summaries.get(String(item.workspaceId)).plan = { tier: item.tier, label: planFor(item.tier).label };
    const active = new Set();
    for (const group of guestCounts) { Object.assign(summaries.get(String(group._id)), { guests: group.guests, invited: group.invited }); group.ids.forEach(id => active.add(String(id))); }
    for (const reply of replies) {
      if (!active.has(String(reply._id))) continue;
      const summary = summaries.get(String(reply.workspaceId)); summary.replied += 1; if (reply.attending === "Yes") summary.attending += reply.people;
    }
    res.json({ events: workspaces.map(item => ({ ...workspacePublic(item), published: Boolean(item.invitationSettings?.published), template: item.invitationSettings?.template || null, summary: summaries.get(String(item._id)) })), types: EVENT_TYPES, maxDrafts: draftLimit(),
      legacyWedding: account.accountMode !== "events" && Boolean(account.partner1Name && account.partner2Name),
      // Display only: the original wedding plan stays with that wedding and never applies to these events.
      legacyPlan: account.accountMode !== "events" ? ({ free: "Classic", plus: "Plus", pro: "Pro" })[account.tier] || null : null });
  } catch (error) { errorResponse(error, res); }
});
router.post("/", async (req, res) => {
  try {
    const result = await createEventDraft({ accountId: req.user.id, retryKey: req.get("Idempotency-Key"), input: req.body });
    res.status(result.replayed ? 200 : 201).json({ event: workspacePublic(result.workspace), replayed: result.replayed });
  } catch (error) { errorResponse(error, res); }
});
router.get("/:id", async (req, res) => {
  try { res.json({ event: workspacePublic(await editableEvent(req.user.id, req.params.id)) }); }
  catch (error) { errorResponse(error, res); }
});
router.put("/:id/setup", async (req, res) => {
  try { res.json({ event: workspacePublic(await saveEventSetup({ accountId: req.user.id, workspaceId: req.params.id, input: req.body })) }); }
  catch (error) { errorResponse(error, res); }
});
router.get("/:id/dashboard", async (req, res) => {
  try { res.json(await invitations.dashboard(req.user.id, req.params.id)); } catch (error) { errorResponse(error, res); }
});
router.get("/:id/guests", async (req, res) => {
  try { res.json(await invitations.listGuests(req.user.id, req.params.id, req.query.page)); } catch (error) { errorResponse(error, res); }
});
router.post("/:id/guests", async (req, res) => {
  try { res.status(201).json({ guest: await invitations.createGuest(req.user.id, req.params.id, req.get("Idempotency-Key"), req.body) }); } catch (error) { errorResponse(error, res); }
});
// CSV import (validated preview, then confirmed import), template and export.
const guestFiles = require("../services/workspaceGuestImport");
const importLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, keyGenerator: req => `account:${req.user.id}`, message: { message: "Too many import attempts. Please wait and try again." } });
// Exports hold personal invitation links: never cache them anywhere.
const sendCsv = (res, name, body) => { res.set("Cache-Control", "no-store, private"); res.set("Content-Type", "text/csv; charset=utf-8"); res.set("Content-Disposition", `attachment; filename="${name}"`); res.send(body); };
router.post("/:id/guests/import", importLimit, async (req, res) => {
  try { res.json(await guestFiles.importGuests(req.user.id, req.params.id, req.body)); } catch (error) { errorResponse(error, res); }
});
router.get("/:id/guests/template", async (req, res) => {
  try { sendCsv(res, "vowlink-guest-template.csv", await guestFiles.templateFile(req.user.id, req.params.id)); } catch (error) { errorResponse(error, res); }
});
router.get("/:id/guests/export", async (req, res) => {
  try { sendCsv(res, "vowlink-guests.csv", await guestFiles.exportGuests(req.user.id, req.params.id, req.get("Origin"))); } catch (error) { errorResponse(error, res); }
});
router.put("/:id/guests/:guestId", async (req, res) => {
  try { res.json({ guest: await invitations.editGuest(req.user.id, req.params.id, req.params.guestId, req.body) }); } catch (error) { errorResponse(error, res); }
});
router.delete("/:id/guests/:guestId", async (req, res) => {
  try { await invitations.editGuest(req.user.id, req.params.id, req.params.guestId, req.body, true); res.status(204).end(); } catch (error) { errorResponse(error, res); }
});
router.put("/:id/invitation", async (req, res) => {
  try { res.json(await invitations.saveSettings(req.user.id, req.params.id, req.body)); } catch (error) { errorResponse(error, res); }
});
// Phase 4B: guest-facing content, gallery, wishes and event-day check-in.
const content = require("../services/workspaceContent");
const checkIn = require("../services/workspaceCheckIn");
router.get("/:id/content", handle(req => content.getContent(req.user.id, req.params.id)));
router.put("/:id/schedule", handle(req => content.saveSchedule(req.user.id, req.params.id, req.body)));
router.put("/:id/faq", handle(req => content.saveFaq(req.user.id, req.params.id, req.body)));
router.put("/:id/wishes/settings", handle(req => content.saveWishSettings(req.user.id, req.params.id, req.body)));
router.get("/:id/wishes", handle(req => content.listWishes(req.user.id, req.params.id)));
router.patch("/:id/wishes/:wishId", handle(req => content.moderateWish(req.user.id, req.params.id, req.params.wishId, req.body)));
const uploadLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 100, standardHeaders: true, legacyHeaders: false, message: { message: "Too many uploads. Please try again later." } });
router.post("/:id/gallery", uploadLimit, handle(req => content.addPhoto(req.user.id, req.params.id, req.body), 201));
router.delete("/:id/gallery/:photoId", handle(req => content.removePhoto(req.user.id, req.params.id, req.params.photoId)));
router.put("/:id/gallery", handle(req => content.saveGallery(req.user.id, req.params.id, req.body)));
router.put("/:id/gallery/:photoId/image", uploadLimit, handle(req => content.replacePhoto(req.user.id, req.params.id, req.params.photoId, req.body)));
// Organizer photo or artwork on the invitation card (one per event).
const invitationPhoto = require("../services/workspaceInvitationPhoto");
router.put("/:id/invitation/photo", uploadLimit, handle(req => invitationPhoto.setInvitationPhoto(req.user.id, req.params.id, req.body)));
router.delete("/:id/invitation/photo", handle(req => invitationPhoto.removeInvitationPhoto(req.user.id, req.params.id)));
// Optional background music (Plus and Pro).
const invitationMusic = require("../services/workspaceInvitationMusic");
router.put("/:id/invitation/music", uploadLimit, handle(req => invitationMusic.setInvitationMusic(req.user.id, req.params.id, req.body)));
router.delete("/:id/invitation/music", handle(req => invitationMusic.removeInvitationMusic(req.user.id, req.params.id)));
router.get("/:id/check-in", handle(req => checkIn.ownerSummary(req.user.id, req.params.id, { query: req.query.q, status: req.query.status })));
router.put("/:id/check-in/pin", handle(req => checkIn.setPin(req.user.id, req.params.id, req.body?.pin ?? null)));
router.post("/:id/check-in/:guestId", handle(req => checkIn.ownerChange(req.user.id, req.params.id, req.params.guestId, "checked_in")));
router.post("/:id/check-in/:guestId/undo", handle(req => checkIn.ownerChange(req.user.id, req.params.id, req.params.guestId, "reset")));
router.put("/:id/gifts", handle(req => content.saveGifts(req.user.id, req.params.id, req.body)));
router.post("/:id/guests/:guestId/whatsapp-share", handle(req => require("../services/workspaceMessaging").recordShare(req.user.id, req.params.id, req.params.guestId, req.body)));
const payments = require("../services/eventPayments");
// Per account: checkout/verify calls are owner actions behind protect().
const checkoutLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, keyGenerator: req => `account:${req.user.id}`, message: { message: "Too many checkout attempts. Please wait and try again." } });
router.get("/:id/plan", handle(req => payments.planOverview(req.user.id, req.params.id)));
router.post("/:id/payments", checkoutLimit, handle(req => payments.initialize(req.user.id, req.params.id, req.body), 201));
router.post("/:id/payments/:reference/verify", checkoutLimit, handle(req => payments.verify(req.user.id, req.params.id, req.params.reference)));
// WhatsApp One-Send (Milestone 3): Pro events, purchased credits, simulated outside production.
const oneSend = require("../services/eventWhatsApp");
const sendLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, keyGenerator: req => `account:${req.user.id}`, message: { message: "Too many sends in a short time. Please wait and try again." } });
router.get("/:id/whatsapp", handle(req => oneSend.overview(req.user.id, req.params.id)));
router.post("/:id/whatsapp/batches", sendLimit, async (req, res) => {
  try { const result = await oneSend.createBatch(req.user.id, req.params.id, req.body); res.status(result.replay ? 200 : 202).json(result); } catch (error) { errorResponse(error, res); }
});
router.get("/:id/whatsapp/batches", handle(req => oneSend.listBatches(req.user.id, req.params.id)));
router.get("/:id/whatsapp/batches/:batchId", handle(req => oneSend.getBatch(req.user.id, req.params.id, req.params.batchId)));
router.put("/:id/whatsapp/guests/:guestId/opt-out", handle(req => oneSend.setOptOut(req.user.id, req.params.id, req.params.guestId, req.body)));
router.post("/:id/whatsapp/packs", checkoutLimit, handle(req => oneSend.initializePack(req.user.id, req.params.id, req.body), 201));
router.post("/:id/whatsapp/packs/:reference/verify", checkoutLimit, handle(req => oneSend.verifyPack(req.user.id, req.params.id, req.params.reference)));
const seating = require("../services/workspaceSeating");
router.get("/:id/seating", handle(req => seating.listSeating(req.user.id, req.params.id)));
router.post("/:id/seating/tables", handle(req => seating.createTable(req.user.id, req.params.id, req.body), 201));
router.put("/:id/seating/tables/:tableId", handle(req => seating.updateTable(req.user.id, req.params.id, req.params.tableId, req.body)));
router.delete("/:id/seating/tables/:tableId", handle(req => seating.deleteTable(req.user.id, req.params.id, req.params.tableId)));
router.put("/:id/seating/guests/:guestId", handle(req => {
  if (!req.body || Object.keys(req.body).some(key => key !== "tableId") || (req.body.tableId !== null && typeof req.body.tableId !== "string")) throw Object.assign(new Error("Choose a table or remove the guest from seating."), { status: 400 });
  return seating.assignGuest(req.user.id, req.params.id, req.params.guestId, req.body.tableId);
}));
module.exports = router;
