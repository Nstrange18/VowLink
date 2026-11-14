const express = require("express");
const rateLimit = require("express-rate-limit");
const { protect } = require("../middleware/auth");
const { EVENT_TYPES } = require("../utils/eventContracts");
const { eventAccount, workspacePublic, draftLimit, createEventDraft, editableEvent, saveEventSetup } = require("../services/eventSetup");
const router = express.Router();
router.use(protect);
router.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 200, standardHeaders: true, legacyHeaders: false }));
function errorResponse(error, res) {
  if (error.status) return res.status(error.status).json({ message: error.message, code: error.code });
  if (["ValidationError", "StrictModeError", "CastError"].includes(error.name)) return res.status(400).json({ message: "Check the highlighted event details.",
    fields: Object.keys(error.errors || {}).map((path) => ({ path, message: error.errors[path].message })) });
  return res.status(500).json({ message: "Could not save event details. Please try again." });
}
router.get("/", async (req, res) => {
  try {
    const account = await eventAccount(req.user.id);
    const workspaces = await require("../models/EventWorkspace").find({ ownerUserId: account._id, dataSource: "workspace" }).sort({ updatedAt: -1 });
    res.json({ events: workspaces.map(workspacePublic), types: EVENT_TYPES, maxDrafts: draftLimit(),
      legacyWedding: account.accountMode !== "events" && Boolean(account.partner1Name && account.partner2Name) });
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
module.exports = router;
