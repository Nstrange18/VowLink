const express = require("express");
const User = require("../models/User");
const Inquiry = require("../models/Inquiry");
const Invitation = require("../models/Invitation");
const RSVP = require("../models/RSVP");
const { protect } = require("../middleware/auth");
const { listReviews, reviewAction } = require("../services/eventPaymentReviews");

const { requirePermission } = require("../utils/adminAccess");
const audit = require("../services/adminAudit");

// Original wedding Super Admin API. Kept working for existing couples; access
// now comes from stored admin roles (Milestone 5), and changes are audited.
const router = express.Router();

router.use(protect);

router.get("/couples", requirePermission("users.read"), async (req, res) => {
  try {
    const couples = await User.find({ role: { $ne: "admin" } })
      .select("-password -resetPasswordToken -resetPasswordExpires")
      .sort({ createdAt: -1 });
    res.status(200).json(couples);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch couples", error: error.message });
  }
});

router.put("/couples/tier/:id", requirePermission("legacy.manage"), async (req, res) => {
  try {
    const { tier } = req.body;
    if (!["unpaid", "free", "plus", "pro"].includes(tier)) {
      return res.status(400).json({ message: "Invalid tier." });
    }

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "Couple account not found." });

    const before = user.tier || "unpaid";
    user.tier = tier;
    await user.save();
    await audit.record(req.admin, { action: "user.legacy_tier", targetType: "user", targetId: user._id, summary: `Wedding plan for ${user.email}: ${before} → ${tier}`,
      reason: typeof req.body.reason === "string" ? req.body.reason.slice(0, 500) : "", before: { tier: before }, after: { tier } });
    res.status(200).json({
      message: `Manually set couple tier to ${tier === "free" ? "CLASSIC" : tier.toUpperCase()}`,
      user,
    });
  } catch (error) {
    res.status(500).json({ message: "Failed to update couple tier", error: error.message });
  }
});

// Permanent deletion of an original wedding account. Super Admins only, and the
// request must repeat the account's email so a stray click cannot delete data.
router.delete("/couples/:id", requirePermission("roles.manage"), async (req, res) => {
  try {
    const userId = req.params.id;
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ message: "Couple account not found." });
    if (user.role === "admin") return res.status(409).json({ message: "Staff accounts cannot be deleted here." });
    if (String(req.body?.confirmEmail || "").trim().toLowerCase() !== String(user.email).toLowerCase()) {
      return res.status(400).json({ message: "Type the account's email to confirm permanent deletion.", code: "CONFIRMATION_REQUIRED" });
    }

    await Inquiry.deleteMany({ user: userId });

    const invitations = await Invitation.find({ userId });
    const invitationIds = invitations.map((inv) => inv._id);

    await RSVP.deleteMany({ invitationId: { $in: invitationIds } });
    await Invitation.deleteMany({ userId });
    await User.findByIdAndDelete(userId);
    await audit.record(req.admin, { action: "user.delete_legacy", targetType: "user", targetId: userId, summary: `Permanently deleted wedding account ${user.email}`,
      reason: typeof req.body?.reason === "string" ? req.body.reason.slice(0, 500) : "", before: { email: user.email, invitations: invitationIds.length } });

    res.status(200).json({ message: "Couple account, invitations, RSVPs, and logs successfully deleted." });
  } catch (error) {
    res.status(500).json({ message: "Failed to delete couple account", error: error.message });
  }
});

// Event-plan payment reconciliation. Records decisions only; refunds are issued
// in the Paystack dashboard. See docs/commercial-policies.md.
const reviewError = (res, error) => {
  if (error.status) return res.status(error.status).json({ message: error.message, code: error.code });
  console.error("[EVENT PAYMENT REVIEW]", error.message);
  return res.status(500).json({ message: "Could not update the payment review." });
};

router.get("/event-payments/review", requirePermission("payments.read"), async (req, res) => {
  try {
    res.status(200).json({ payments: await listReviews({ state: typeof req.query.state === "string" ? req.query.state : undefined }) });
  } catch (error) { reviewError(res, error); }
});

router.post("/event-payments/:reference/review", requirePermission("payments.review"), async (req, res) => {
  try {
    const payment = await reviewAction(req.user.id, req.params.reference, req.body);
    await audit.record(req.admin, { action: `payment.${req.body?.action}`, targetType: "payment", targetId: req.params.reference, summary: `Payment review: ${req.body?.action} on ${req.params.reference}`, reason: req.body?.note || "" });
    res.status(200).json({ payment });
  } catch (error) { reviewError(res, error); }
});

module.exports = router;
