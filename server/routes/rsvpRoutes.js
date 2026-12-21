const express = require("express");
const { usesPeople, rsvpLimit } = require("../utils/legacyPlanLimits");
const RSVP = require("../models/RSVP");
const Invitation = require("../models/Invitation");
const mongoose = require("mongoose");
const { currentSort, findCurrentRsvp, currentRsvps } = require("../utils/rsvpState");
const { persistRsvp } = require("../services/rsvpPersistence");
const { protect } = require("../middleware/auth");
const rateLimit = require("express-rate-limit");
const { ipKeyGenerator } = rateLimit;
const { sendRsvpCoupleAlert, sendRsvpGuestConfirmation, sendRsvpLimitReachedAlert } = require("../utils/email");

const router = express.Router();

// ── Rate limiter for RSVP submissions ────────────────────────────────────────
// Protects the RSVP form from spam/bot submissions.

// Guests at one venue, or on one mobile network, share an address: allow many of them,
// but only a few tries for each invitation.

const rsvpAddressLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many RSVP attempts. Please wait 10 minutes and try again.",
  },
});

const rsvpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: 5, // 5 attempts per invitation from one address every 10 minutes
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}:${String(req.body?.invitationId).slice(0, 100)}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many RSVP attempts. Please wait 10 minutes and try again.",
  },
});

const getInvitedGuestCount = (invitation, plusOnePolicy) => {
  const base = invitation.allowedGuests || 1;
  if (plusOnePolicy === "plus_one_allowed") {
    return Math.min(base + 1, 10);
  }
  return base;
};

// PUBLIC: Submit RSVP (guests don't need to be logged in)
router.post("/", rsvpAddressLimiter, rsvpLimiter, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const { invitationId, guestName, guestEmail, phone, attending, mealPreference, message } = req.body;

    if (!invitationId || !guestName || !phone || !attending) {
      return res.status(400).json({
        message: "Invitation ID, guest name, phone, and attendance are required.",
      });
    }

    if (!mongoose.isValidObjectId(invitationId) || !["Yes", "No"].includes(attending) ||
        typeof guestName !== "string" || !guestName.trim() || typeof phone !== "string" || !phone.trim() ||
        (mealPreference && !["No Preference", "Chicken", "Fish", "Vegetarian", "Vegan"].includes(mealPreference))) {
      return res.status(400).json({ message: "Invalid RSVP details." });
    }

    const invitation = await Invitation.findById(invitationId).populate("userId", "plusOnePolicy email partner1Name partner2Name weddingDate weddingTime rsvpDeadline venue tier planLimitModel weddingLifecycle");
    if (!invitation) {
      return res.status(404).json({ message: "Invitation not found." });
    }

    const couple = invitation.userId;
    if (!couple) return res.status(404).json({ message: "Invitation not found." });
    // A cancelled wedding takes no new replies (December 2026).
    if (require("../utils/weddingLifecycle").isCancelled(couple)) return res.status(403).json({ code: "WEDDING_CANCELLED", message: "This wedding has been cancelled, so replies are closed. Please contact the couple." });
    const deadline = couple.rsvpDeadline == null ? null : new Date(couple.rsvpDeadline).getTime();
    if (deadline !== null && (!Number.isFinite(deadline) || Date.now() > deadline)) {
      return res.status(403).json({ message: "RSVP is now closed. Please contact the couple." });
    }
    const existing = await findCurrentRsvp(invitationId);
    let currentRsvpCount = 0;
    if (couple) {
      if ((couple.tier || "unpaid") === "unpaid") {
        return res.status(403).json({
          message: "This wedding workspace is not active yet.",
        });
      }

      const coupleInvitations = await Invitation.find({ userId: couple._id }).select("_id");
      const invitationIds = coupleInvitations.map((i) => i._id);
      currentRsvpCount = (await RSVP.distinct("invitationId", { invitationId: { $in: invitationIds } })).length;

      // Replies per link are capped under the original rule; people-counted plans (D3) are
      // capped when invitations are made, so a reply is never refused for count.
      const replyCap = rsvpLimit(couple);
      if (!existing && replyCap !== null && currentRsvpCount >= replyCap) {
        return res.status(403).json({
          message: couple.tier === "pro" ? "This wedding invitation has reached the maximum limit of 500 RSVP responses."
            : `This wedding invitation has reached the maximum limit of ${replyCap} RSVP responses for the ${couple.tier === "free" ? "Classic" : "Plus"} plan. To accept more RSVPs, the couple needs to upgrade their plan.`,
        });
      }
    }

    const plusOnePolicy = invitation.userId?.plusOnePolicy || "invitation_only";
    const submittedCount = req.body.numberOfGuests ?? 1;
    if (attending === "Yes" && (!Number.isInteger(submittedCount) || submittedCount < 1 || submittedCount > getInvitedGuestCount(invitation, plusOnePolicy))) {
      return res.status(400).json({ message: "Confirmed guest count must be within your invitation allowance." });
    }
    const numberOfGuests = attending === "Yes" ? submittedCount : 0;

    const values = {
      currentKey: String(invitation._id),
      invitationId,
      guestName,
      guestEmail: guestEmail || "",
      phone,
      attending,
      numberOfGuests,
      headcountConfirmed: true,
      mealPreference: mealPreference || "No Preference",
      message,
    };
    const rsvp = await persistRsvp({ invitationId: invitation._id, values });

    // ── Fire emails async (don't block response) ──────────────────────────
    if (couple) {
      const coupleName = `${couple.partner1Name} & ${couple.partner2Name}`;

      // Alert the couple
      sendRsvpCoupleAlert({
        coupleEmail: couple.email,
        coupleName,
        guestName,
        attending,
        guestCount: numberOfGuests,
        weddingDate: couple.weddingDate,
      }).catch(() => {});

      // Confirm to guest if they provided an email
      if (guestEmail) {
        sendRsvpGuestConfirmation({
          guestEmail,
          guestName,
          coupleName,
          attending,
          weddingDate: couple.weddingDate,
          venue: couple.venue,
        }).catch(() => {});
      }

      // Check if RSVP limit is reached with this submission
      const limit = couple.tier === "free" ? 20 : couple.tier === "plus" ? 100 : 500;
      if (!existing && !usesPeople(couple) && (couple.tier === "free" || couple.tier === "plus") && currentRsvpCount + 1 === limit) {
        sendRsvpLimitReachedAlert({
          coupleEmail: couple.email,
          coupleName,
          tier: couple.tier,
          limit
        }).catch(() => {});
      }
    }

    res.status(201).json({ message: "RSVP submitted successfully", data: {
      guestName: rsvp.guestName, attending: rsvp.attending,
      numberOfGuests: rsvp.numberOfGuests, headcountConfirmed: rsvp.headcountConfirmed,
    } });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    res.status(500).json({ message: "Failed to submit RSVP" });
  }
});

// PROTECTED: Get RSVPs for the logged-in user's invitations only
router.get("/", protect, async (req, res) => {
  try {
    // First get all invitation IDs belonging to this user
    const userInvitations = await Invitation.find({ userId: req.user.id }).select("_id");
    const invitationIds = userInvitations.map((i) => i._id);

    const rsvps = await RSVP.find({ invitationId: { $in: invitationIds } })
      .populate("invitationId", "guestName slug category allowedGuests senderGroup")
      .sort(currentSort);

    res.status(200).json(currentRsvps(rsvps));
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch RSVPs", error: error.message });
  }
});

module.exports = router;
