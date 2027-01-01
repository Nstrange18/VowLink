const express = require("express");
const rateLimit = require("express-rate-limit");
const { ipKeyGenerator } = rateLimit;
const { protect } = require("../middleware/auth");
const payouts = require("../services/payoutAccounts");
const gifts = require("../services/giftPayments");

// Online cash gifts (December 2026). Couple routes need their session; guest routes are
// reached through a guest link and are rate limited. Nothing here is on until
// ONLINE_GIFTS_ENABLED=true, so the routes answer "not available" in production until
// the owner turns the feature on.
const router = express.Router();
router.use((req, res, next) => { res.set("Cache-Control", "no-store"); res.set("Referrer-Policy", "no-referrer"); next(); });
const handle = (work) => async (req, res) => {
  try { res.json(await work(req)); } catch (error) {
    if (!error.status) console.error("[GIFTS] Unexpected error:", error.name, error.code || "");
    res.status(error.status || 500).json({ message: error.status ? error.message : "Something went wrong. Nothing has been charged. Please retry.", ...(error.status && error.code ? { code: error.code } : {}) });
  }
};
const byUser = (req) => String(req.user?.id || ipKeyGenerator(req.ip));
// Looking up account names is limited, so the form cannot be used to search other people's accounts.
const lookupLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, keyGenerator: byUser, standardHeaders: true, legacyHeaders: false, message: { message: "Too many account checks. Please wait 15 minutes and try again." } });
const coupleLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 200, keyGenerator: byUser, standardHeaders: true, legacyHeaders: false });
// Per connection, so it allows for a venue where every guest shares one Wi-Fi address.
const guestLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { message: "Too many attempts. Please try again later." } });
const readLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false });
const ownerOnly = (req, res, next) => (req.user?.type ? res.status(403).json({ message: "Sign in as the account owner." }) : next());

// Couple: payout account (one per account, used by all of its events).
router.get("/payout-account", protect, ownerOnly, coupleLimit, handle((req) => payouts.overview(req.user.id)));
router.get("/banks", protect, ownerOnly, coupleLimit, handle(async () => ({ banks: await payouts.banks() })));
router.post("/payout-account/check", protect, ownerOnly, lookupLimit, handle((req) => payouts.check(req.user.id, req.body)));
router.put("/payout-account", protect, ownerOnly, lookupLimit, handle((req) => payouts.save(req.user.id, req.body)));
// Couple: switch online gifts on or off, and see what guests gave.
router.get("/events/:id", protect, ownerOnly, coupleLimit, handle((req) => gifts.eventGifts(req.user.id, req.params.id)));
router.put("/events/:id/online", protect, ownerOnly, coupleLimit, handle((req) => gifts.setEventOnline(req.user.id, req.params.id, req.body)));
router.get("/wedding", protect, ownerOnly, coupleLimit, handle((req) => gifts.weddingGifts(req.user.id)));
router.put("/wedding/online", protect, ownerOnly, coupleLimit, handle((req) => gifts.setWeddingOnline(req.user.id, req.body)));

// Guests: the breakdown before paying, starting checkout, and the thank-you check.
router.get("/quote", readLimit, handle((req) => gifts.quote(req.query.amount)));
router.post("/event/:token", guestLimit, handle((req) => gifts.start("event", req.params.token, req.body)));
router.post("/wedding/:slug", guestLimit, handle((req) => gifts.start("wedding", req.params.slug, req.body)));
router.get("/status/:reference", readLimit, handle((req) => gifts.guestStatus(req.params.reference)));
module.exports = router;
