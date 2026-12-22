const express = require("express");
const rateLimit = require("express-rate-limit");
const jwt = require("jsonwebtoken");
const { protect } = require("../middleware/auth");
const { requirePermission } = require("../utils/adminAccess");
const workspace = require("../services/vendorWorkspace");
const listing = require("../services/vendorListing");
const admin = require("../services/vendorAdmin");
const marketplace = require("../services/vendorMarketplace");

// Vendor marketplace (Milestone 4). Three routers, all on the normal VowLink
// account token: there is no vendor login, password or token type.
const LIMIT_MESSAGE = { message: "Too many requests. Please wait a moment and try again." };
// Public routes limit by IP; signed-in routes by account, so people sharing one network are not blocked together.
const limiter = (max, windowMs = 15 * 60 * 1000) => rateLimit({ windowMs, max, standardHeaders: true, legacyHeaders: false, message: LIMIT_MESSAGE });
const accountLimiter = (max, windowMs = 15 * 60 * 1000) => rateLimit({ windowMs, max, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => `account:${req.user.id}`, message: LIMIT_MESSAGE });
function send(res, error) {
  if (error.status) return res.status(error.status).json({ message: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) });
  if (error.name === "CastError") return res.status(404).json({ message: "Not found." });
  if (["ValidationError", "StrictModeError"].includes(error.name)) return res.status(400).json({ message: "Check the highlighted details." });
  if (error.name === "ImageUploadError" || error.code === "INVALID_IMAGE") return res.status(400).json({ message: error.message });
  console.error("[VENDORS] Unexpected error:", error.name, error.code || "");
  return res.status(500).json({ message: "Something went wrong. Please try again." });
}
// Off unless VENDOR_MARKETPLACE_ENABLED is "true", so deploying this code does not open the marketplace.
const marketplaceEnabled = () => process.env.VENDOR_MARKETPLACE_ENABLED === "true";
const featureGate = (req, res, next) => marketplaceEnabled() ? next() : res.status(404).json({ message: "The vendor marketplace is not available yet.", code: "VENDOR_MARKETPLACE_DISABLED" });
const handle = (fn) => async (req, res) => { try { res.json(await fn(req, res)); } catch (error) { send(res, error); } };
const noStore = (req, res, next) => { res.set("Cache-Control", "no-store"); res.vary("Authorization"); next(); };
// Public pages work signed out; a valid token only tells us who is looking.
const optionalUser = (req, res, next) => {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (token) { try { req.user = jwt.verify(token, process.env.JWT_SECRET); } catch { /* treated as signed out */ } }
  next();
};

// ── /api/vendors: the signed-in account's own vendor workspace ──────────────
const own = express.Router();
own.use(featureGate, noStore, protect, accountLimiter(300));
own.get("/me", handle((req) => workspace.overview(req.user.id)));
own.post("/me/activate", accountLimiter(10), handle((req) => workspace.activate(req.user.id, req.body)));
own.put("/me/profile", handle((req) => workspace.save(req.user.id, req.body)));
own.post("/me/images", accountLimiter(60), express.json({ limit: "8mb" }), handle((req) => workspace.addImage(req.user.id, req.body)));
own.delete("/me/images/:imageId", handle((req) => workspace.removeImage(req.user.id, String(req.params.imageId))));
own.post("/me/submit", accountLimiter(20), handle((req) => workspace.submit(req.user.id)));
own.post("/me/listing/trial", accountLimiter(10), handle((req) => workspace.startTrial(req.user.id, req.body)));
own.post("/me/listing/pause", handle((req) => workspace.setPaused(req.user.id, true)));
own.post("/me/listing/resume", handle((req) => workspace.setPaused(req.user.id, false)));
own.get("/me/listing/payments", handle((req) => listing.history(req.user.id)));
own.post("/me/listing/checkout", accountLimiter(10), handle((req) => listing.initialize(req.user.id, req.body)));
own.get("/me/listing/verify/:reference", accountLimiter(60), handle((req) => listing.verify(req.user.id, req.params.reference)));
own.get("/me/inquiries", handle((req) => workspace.inquiries(req.user.id, req.query)));
own.patch("/me/inquiries/:id", handle((req) => workspace.setInquiryStatus(req.user.id, String(req.params.id), req.body?.status)));

// ── /api/marketplace: free public browsing and contact ──────────────────────
const pub = express.Router();
pub.use(featureGate, express.json({ limit: "32kb" }), optionalUser);
pub.get("/vendors", limiter(300), handle((req, res) => { res.set("Cache-Control", "no-store"); return marketplace.search(req.query); }));
pub.get("/vendors/:slug", limiter(300), handle((req, res) => { res.set("Cache-Control", "no-store"); return marketplace.profile(req.params.slug, req.user?.id); }));
pub.post("/vendors/:slug/inquiries", limiter(10, 60 * 60 * 1000), handle((req) => marketplace.inquire(req.params.slug, req.body, { ip: req.ip, userId: req.user?.id })));
pub.post("/vendors/:slug/reports", limiter(5, 60 * 60 * 1000), handle((req) => marketplace.report(req.params.slug, req.body, { ip: req.ip, userId: req.user?.id })));

// ── /api/vendor-admin: Super Admin approval, verification and moderation ────
const review = express.Router();
review.use(featureGate, noStore, protect, requirePermission("vendors.review"), accountLimiter(300));
review.get("/access", (req, res) => res.json({ ok: true }));
review.get("/vendors", handle((req) => admin.list(req.query)));
review.get("/vendors/:id", handle((req) => admin.detail(String(req.params.id))));
review.post("/vendors/:id/decision", handle((req) => admin.decide(String(req.params.id), req.body, req.admin)));
review.put("/vendors/:id/checks", handle((req) => admin.setChecks(String(req.params.id), req.body, req.admin)));
review.get("/reports", handle((req) => admin.reports(req.query)));
review.patch("/reports/:id", handle((req) => admin.resolveReport(String(req.params.id), req.body, req.admin)));

module.exports = { own, pub, review, marketplaceEnabled };
