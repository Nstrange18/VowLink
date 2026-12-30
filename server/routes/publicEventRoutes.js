const express = require("express");
const rateLimit = require("express-rate-limit");
const { ipKeyGenerator } = rateLimit;
const service = require("../services/workspaceInvitations");
const router = express.Router();
router.use((req, res, next) => { res.set("Cache-Control", "no-store"); res.set("Referrer-Policy", "no-referrer"); next(); });
const readLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false });
// Guests at one venue, or on one mobile network, share an address: allow many of them,
// but only a few tries for each invitation.
const addressLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { message: "Too many responses. Please try again later." } });
const writeLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 5, keyGenerator: (req) => `${ipKeyGenerator(req.ip)}:${req.params.token.slice(0, 100)}`, standardHeaders: true, legacyHeaders: false, message: { message: "Too many responses. Please try again later." } });
function failure(error, res) { res.status(error.status || 500).json({ message: error.status ? error.message : "Could not save your response. Please retry.", ...(error.status && error.code ? { code: error.code } : {}) }); }
router.get("/invitations/:token", readLimit, async (req, res) => {
  try { res.json(await service.publicView(req.params.token)); } catch (error) { failure(error, res); }
});
router.post("/invitations/:token/rsvp", addressLimit, writeLimit, async (req, res) => {
  try { res.json({ response: await service.respond(req.params.token, req.body) }); } catch (error) { failure(error, res); }
});
// Open registration for public events. Attendees often share one venue or
// office network, so the per-address ceiling is higher than for RSVP edits.
const registration = require("../services/workspaceRegistration");
const registerLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { message: "Too many registrations from this network. Please try again later." } });
router.get("/register/:slug", readLimit, async (req, res) => {
  try { res.json(await registration.publicRegistration(req.params.slug)); } catch (error) { failure(error, res); }
});
router.post("/register/:slug", registerLimit, async (req, res) => {
  try { res.status(201).json(await registration.register(req.params.slug, req.body)); } catch (error) { failure(error, res); }
});
// Event-day entry. QR tokens are guest capabilities; acting requires the
// owner's session or an usher PIN token for this event.
const checkIn = require("../services/workspaceCheckIn");
const pinLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, message: { message: "Too many PIN attempts. Please wait and try again." } });
const scanLimit = rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false });
const checkInFailure = (error, res) => res.status(error.status || 500).json({ message: error.status ? error.message : "Check-in failed. Please retry.", ...(error.status && error.code ? { code: error.code } : {}) });
const entry = (work) => async (req, res) => { try { res.json(await work(req)); } catch (error) { checkInFailure(error, res); } };
router.get("/check-in/:token", scanLimit, entry(req => checkIn.preview(req.params.token)));
router.post("/check-in/:token/access", pinLimit, entry(req => checkIn.access(req.params.token, req.body?.pin)));
router.post("/check-in/:token", scanLimit, entry(req => checkIn.scanCheckIn(req.params.token, { authorization: req.get("Authorization"), accessToken: req.body?.accessToken, expectedEvent: typeof req.body?.event === "string" ? req.body.event : undefined })));
router.post("/check-in-staff/access", pinLimit, entry(req => checkIn.accessByEvent(req.body?.event, req.body?.pin)));
router.post("/check-in-staff/search", scanLimit, entry(req => checkIn.staffSearch(req.body || {})));
router.post("/check-in-staff/:guestId", scanLimit, entry(req => checkIn.staffChange(req.params.guestId, req.body?.accessToken, "checked_in")));
router.post("/check-in-staff/:guestId/undo", scanLimit, entry(req => checkIn.staffChange(req.params.guestId, req.body?.accessToken, "reset")));
module.exports = router;
