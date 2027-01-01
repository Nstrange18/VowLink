const { publicWeddingSite } = require("../utils/weddingSite");
const { checkNewInvitations, checkPartyChange, capacitySummary } = require("../utils/legacyPlanLimits");
const { withAccountGuestLock } = require("../utils/legacyGuestLock");
const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Invitation = require("../models/Invitation");
const RSVP = require("../models/RSVP");
const { currentSort, findCurrentRsvp, currentRsvps, hasCurrentRsvp, checkInRsvpIssue } = require("../utils/rsvpState");
const Table = require("../models/Table");
const User = require("../models/User");
const { protect } = require("../middleware/auth");

const router = express.Router();

const createSlug = (name) =>
  name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-");
const createCheckInToken = () => crypto.randomBytes(24).toString("hex");

const createCheckInAccessToken = (userId, pinUpdatedAt) =>
  jwt.sign(
    {
      type: "check_in",
      userId: String(userId),
      pinUpdatedAt: pinUpdatedAt ? new Date(pinUpdatedAt).toISOString() : null,
    },
    process.env.JWT_SECRET,
    { expiresIn: "18h" }
  );

const ALLOWED_GUEST_CATEGORIES = ["VIP", "Family", "Friend", "Colleague", "Guest"];
const GUEST_CATEGORY_ALIASES = {
  vip: "VIP",
  vips: "VIP",
  family: "Family",
  families: "Family",
  relative: "Family",
  relatives: "Family",
  friend: "Friend",
  friends: "Friend",
  colleague: "Colleague",
  colleagues: "Colleague",
  coworker: "Colleague",
  coworkers: "Colleague",
  co_worker: "Colleague",
  co_workers: "Colleague",
  guest: "Guest",
  guests: "Guest",
};

const normalizeGuestCategory = (value) => {
  const raw = String(value || "").trim();
  if (!raw) return "Guest";

  const exact = ALLOWED_GUEST_CATEGORIES.find((category) => category.toLowerCase() === raw.toLowerCase());
  if (exact) return exact;

  const normalized = raw.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return GUEST_CATEGORY_ALIASES[normalized] || "Guest";
};

const getCheckInEligibilityIssue = async (invitation) => {
  return checkInRsvpIssue(invitation._id);
};

const getOptionalUserFromRequest = (req) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;

  try {
    return jwt.verify(authHeader.split(" ")[1], process.env.JWT_SECRET);
  } catch {
    return null;
  }
};

// Staff check-in override: read from the stored admin roles, never the token claims.
const isSuperAdminUser = async (authUser) => {
  if (!authUser?.id) return false;
  const account = await User.findById(authUser.id).select("role adminRoles accountStatus").lean();
  return require("../utils/adminAccess").isSuperAdmin(account);
};

const canUseCheckIn = (user) => ["plus", "pro"].includes(user?.tier || "unpaid");
const canUseAdvancedCheckIn = (user) => (user?.tier || "unpaid") === "pro";
// Search, manual check-in and undo match Your events: the couple's own account can use them on
// Plus and Pro; ushers signing in with the PIN (staff mode) stay a Pro feature.
const canUseStaffTools = (user, authority) => (authority?.via === "couple" ? canUseCheckIn(user) : canUseAdvancedCheckIn(user));

const requireActiveWorkspace = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).select("tier");
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }
    if ((user.tier || "unpaid") === "unpaid") {
      return res.status(403).json({ message: "Choose a plan to activate your wedding workspace." });
    }
    req.currentUser = user;
    next();
  } catch (error) {
    res.status(500).json({ message: "Failed to verify plan access", error: error.message });
  }
};

const requireProWorkspace = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).select("tier");
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }
    if ((user.tier || "unpaid") !== "pro") {
      return res.status(403).json({ message: "This action is available on the Pro plan." });
    }
    req.currentUser = user;
    next();
  } catch (error) {
    res.status(500).json({ message: "Failed to verify plan access", error: error.message });
  }
};

const getCheckInAccessForEvent = async (req, userId) => {
  if (!req.body?.accessToken) return false;

  try {
    const decoded = jwt.verify(req.body.accessToken, process.env.JWT_SECRET);
    if (decoded.type !== "check_in" || String(decoded.userId) !== String(userId)) return false;

    const user = await User.findById(userId).select("checkInPinHash checkInPinUpdatedAt tier");
    if (!user?.checkInPinHash || !user.checkInPinUpdatedAt || !decoded.pinUpdatedAt) return false;

    return new Date(user.checkInPinUpdatedAt).toISOString() === decoded.pinUpdatedAt;
  } catch {
    return false;
  }
};

const getCheckInAuthority = async (req, userId) => {
  const authUser = getOptionalUserFromRequest(req);
  const isOwner = authUser && String(userId) === String(authUser.id);
  const isSuperAdmin = await isSuperAdminUser(authUser);
  const hasCheckInAccess = await getCheckInAccessForEvent(req, userId);
  const via = isSuperAdmin ? "admin" : isOwner ? "couple" : hasCheckInAccess ? "pin" : "unknown";

  return { authUser, isOwner, isSuperAdmin, hasCheckInAccess, via };
};

// Staff mode: the wedding owner's own signed-in session acts as an usher without a PIN
// (recorded as "couple"); ushers keep using the event PIN access token ("pin").
const getStaffAuthority = async (req, userId) => {
  const authUser = getOptionalUserFromRequest(req);
  if (authUser?.id && !authUser.type && String(authUser.id) === String(userId)) return { via: "couple", by: authUser.id };
  return await getCheckInAccessForEvent(req, userId) ? { via: "pin" } : null;
};

// One conditional write per check-in, so two devices scanning the same pass at once
// produce exactly one entry; the second sees "already checked in".
const markCheckedIn = async (invitation, { via, by, note }) => {
  const at = new Date();
  const set = { checkedIn: true, checkedInAt: at, checkedInVia: via };
  const entry = { action: "checked_in", at, via, note };
  if (by) { set.checkedInBy = by; entry.by = by; }
  return Invitation.findOneAndUpdate({ _id: invitation._id, checkedIn: { $ne: true } },
    { $set: set, ...(by ? {} : { $unset: { checkedInBy: 1 } }), $push: { checkInHistory: entry } }, { returnDocument: "after" });
};
const markReset = async (invitation, { via, by, note }) => {
  const entry = { action: "reset", at: new Date(), via, note };
  if (by) entry.by = by;
  return Invitation.findOneAndUpdate({ _id: invitation._id, checkedIn: true },
    { $set: { checkedIn: false, checkedInVia: "unknown" }, $unset: { checkedInAt: 1, checkedInBy: 1 }, $push: { checkInHistory: entry } }, { returnDocument: "after" });
};
// A scanner opened for one wedding must not admit a pass from another.
const wrongEvent = (req, invitation) => req.body?.eventId && String(req.body.eventId) !== String(invitation.userId?._id || invitation.userId);

const ensureInvitationCheckInToken = async (invitation) => {
  if (invitation.checkInToken) return invitation.checkInToken;

  let token = createCheckInToken();
  while (await Invitation.exists({ checkInToken: token })) {
    token = createCheckInToken();
  }

  invitation.checkInToken = token;
  await invitation.save();
  return token;
};

const normalizeSeatName = (name) => String(name || "").trim().toLowerCase();

const findSeatingAssignment = (tables, guestName) => {
  const normalizedGuestName = normalizeSeatName(guestName);
  if (!normalizedGuestName) return null;

  for (const table of tables || []) {
    const assignedGuests = Array.isArray(table.assignedGuests) ? table.assignedGuests : [];
    const seatIndex = assignedGuests.findIndex((name) => normalizeSeatName(name) === normalizedGuestName);
    if (seatIndex !== -1) {
      return {
        tableName: table.name || "",
        tableCapacity: table.capacity || null,
        seatNumber: seatIndex + 1,
      };
    }
  }

  return null;
};

const withCheckInContext = async (invitation, tables = null) => {
  if (!invitation) return invitation;

  const plainInvitation = typeof invitation.toObject === "function" ? invitation.toObject() : { ...invitation };
  const seatingTables =
    tables ||
    (await Table.find({ userId: plainInvitation.userId?._id || plainInvitation.userId }).select("name capacity assignedGuests"));
  const seating = findSeatingAssignment(seatingTables, plainInvitation.guestName);

  const rsvp = await findCurrentRsvp(plainInvitation._id);
  return {
    ...plainInvitation,
    hasRSVPed: Boolean(rsvp),
    confirmedGuests: rsvp?.attending === "Yes" ? rsvp.numberOfGuests || 1 : 0,
    partySize: plainInvitation.allowedGuests || 1,
    tableName: seating?.tableName || "",
    tableCapacity: seating?.tableCapacity || null,
    seatNumber: seating?.seatNumber || null,
  };
};

const cleanWhatsAppNumber = (phone) => {
  if (!phone) return "";
  const raw = String(phone).trim();
  let cleaned = raw.replace(/[\s+\-()]/g, "");
  if (raw.startsWith("00")) {
    cleaned = cleaned.replace(/^00/, "");
  }
  if (/^0\d{10}$/.test(cleaned)) {
    cleaned = "234" + cleaned.substring(1);
  }
  if (cleaned.length < 7 || !/^\d+$/.test(cleaned)) {
    return "";
  }
  return cleaned;
};

const publicWeddingFields = "partner1Name partner2Name weddingDate weddingTime rsvpDeadline venue venueName receptionLocation receptionName dressCode weddingColors plusOnePolicy kidsAllowed cardTheme defaultGuestTheme customCardBg pageBgTemplate customTextColor customTextColors userHasCustomTextColor customFontFamily customVerticalOffset customTextSize customTextSizeTitle customTextSizeSubtitle customTextSizeCoupleNames customTextSizeGreeting customTextSizeMessage customTextSizeDetails customTextSizeReception customTextSizeColors customTextBoldness couplePhotoUrl customShareMessage coupleOverlayOpacity musicUrl galleryPhotos gallerySettings galleryCaptions tier registryEnabled registryOnlineGifts registryBankName registryAccountName registryAccountNumber registryNotes honeymoonFundTarget honeymoonFundCurrent timeline customTextAlign userHasCustomAlignment customHorizontalOffset smartLayoutEnabled weddingSite inviteDesign guestPage weddingLifecycle";
router.get("/slug/:slug", async (req, res) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  try {
    const invitation = await Invitation.findOne({
      slug: req.params.slug,
    }).populate(
      "userId",
      publicWeddingFields,
    );

    if (!invitation) {
      return res.status(404).json({ message: "Invitation not found" });
    }

    if ((invitation.userId?.tier || "unpaid") === "unpaid") {
      return res.status(403).json({ message: "This wedding workspace is not active yet." });
    }

    await ensureInvitationCheckInToken(invitation);

    const rsvp = await findCurrentRsvp(invitation._id);
    // This is a capability URL, not an authenticated owner response. Preserve
    // the entry QR capability, but never serialize contacts/provider/history.
    const source = invitation.toObject();
    const publicInvitation = Object.fromEntries(
      ["_id", "guestName", "slug", "greeting", "customMessage", "allowedGuests", "category", "checkInToken"]
        .filter(key => source[key] !== undefined).map(key => [key, source[key]]),
    );
    publicInvitation.userId = source.userId && Object.fromEntries(
      ["_id", ...publicWeddingFields.split(" ")].filter(key => source.userId[key] !== undefined)
        .map(key => [key, source.userId[key]]),
    );
    if (publicInvitation.userId) {
      const site = publicWeddingSite(publicInvitation.userId.weddingSite);
      delete publicInvitation.userId.weddingSite;
      if (site) publicInvitation.userId.weddingSite = site;
      // Guests get the chosen design and picture address, never the storage key.
      const design = require("../services/legacyInviteDesign").publicDesign(publicInvitation.userId.inviteDesign);
      if (design?.template) publicInvitation.userId.inviteDesign = design; else delete publicInvitation.userId.inviteDesign;
      // Postponed or cancelled weddings: only the guest notice, never internal dates.
      const lifecycle = require("../utils/weddingLifecycle").guestNotice(publicInvitation.userId);
      delete publicInvitation.userId.weddingLifecycle;
      publicInvitation.lifecycle = lifecycle;
      if (lifecycle.state === "cancelled") delete publicInvitation.checkInToken;
      if (lifecycle.state === "cancelled") publicInvitation.userId.registryEnabled = false;
      if (!publicInvitation.userId.registryEnabled) {
        for (const field of ["registryBankName", "registryAccountName", "registryAccountNumber", "registryNotes", "honeymoonFundTarget", "honeymoonFundCurrent"]) delete publicInvitation.userId[field];
      }
      // Online gifts live: guests give through checkout, so the account number is not shown.
      const gifts = require("../services/giftPayments");
      const online = publicInvitation.userId.registryEnabled && await gifts.weddingOnline(source.userId);
      delete publicInvitation.userId.registryOnlineGifts;
      if (online) {
        for (const field of ["registryBankName", "registryAccountName", "registryAccountNumber"]) delete publicInvitation.userId[field];
        publicInvitation.userId.onlineGifts = gifts.guestOffer();
        if (publicInvitation.userId.registryNotes) publicInvitation.userId.registryNotes = require("../utils/giftNote").guestNote(publicInvitation.userId.registryNotes, true);
      }
    }
    res.status(200).json({ ...publicInvitation, hasRSVPed: Boolean(rsvp),
      rsvp: rsvp ? { guestName: rsvp.guestName,
        attending: rsvp.attending, numberOfGuests: rsvp.numberOfGuests, headcountConfirmed: rsvp.headcountConfirmed,
        mealPreference: rsvp.mealPreference, message: rsvp.message } : null });
  } catch (error) {
    res
      .status(500)
      .json({ message: "Failed to fetch invitation" });
  }
});

// ── Wedding wishes moderation (December 2026) ─────────────────────────────
// The couple reviews the messages guests leave with their RSVP: approve, hide, remove (or
// restore). Only the couple's own session; every wish is checked to belong to one of their
// invitations. Removing never deletes the RSVP or its message. Wishes left before this
// existed have no status and stay shown unless the couple hides or removes them.
const WISH_STATUSES = ["approved", "hidden", "pending", "removed"];
const wishShown = (rsvp, approval) => !["hidden", "removed"].includes(rsvp.wishStatus) && (!approval || rsvp.wishStatus !== "pending");
async function coupleWishes(userId) {
  const invitations = await Invitation.find({ userId }).select("_id guestName").lean();
  const names = new Map(invitations.map((item) => [String(item._id), item.guestName]));
  const records = await RSVP.find({ invitationId: { $in: [...names.keys()] }, workspaceId: { $exists: false } })
    .select("invitationId currentKey updatedAt guestName message attending createdAt wishStatus").sort(currentSort);
  return { names, wishes: currentRsvps(records).filter((rsvp) => rsvp.message) };
}
const ownerSession = (req) => !req.user?.type; // a check-in PIN token is not the couple
router.get("/wishes", protect, async (req, res) => {
  try {
    if (!ownerSession(req)) return res.status(403).json({ message: "Sign in as the couple to review wishes." });
    const couple = await User.findById(req.user.id).select("wishSettings role");
    if (!couple) return res.status(404).json({ message: "User not found" });
    const approval = Boolean(couple.wishSettings?.requireApproval);
    const { names, wishes } = await coupleWishes(couple._id);
    res.json({ requireApproval: approval, wishes: wishes.map((rsvp) => ({ id: String(rsvp._id), guestName: rsvp.guestName, invitedAs: names.get(String(rsvp.invitationId)) || "",
      message: rsvp.message, attending: rsvp.attending, status: rsvp.wishStatus || (approval ? "approved" : "shown"), shown: rsvp.attending === "Yes" && wishShown(rsvp, approval), updatedAt: rsvp.updatedAt })) });
  } catch (error) { res.status(500).json({ message: "Could not load wishes." }); }
});
router.put("/wishes/settings", protect, async (req, res) => {
  try {
    if (!ownerSession(req)) return res.status(403).json({ message: "Sign in as the couple to change wish settings." });
    const body = req.body || {};
    if (Object.keys(body).some((key) => key !== "requireApproval") || typeof body.requireApproval !== "boolean") return res.status(400).json({ message: "Check the wish settings." });
    await User.updateOne({ _id: req.user.id }, { $set: { "wishSettings.requireApproval": body.requireApproval } });
    res.json({ requireApproval: body.requireApproval });
  } catch (error) { res.status(500).json({ message: "Could not save wish settings." }); }
});
router.patch("/wishes/:rsvpId", protect, async (req, res) => {
  try {
    if (!ownerSession(req)) return res.status(403).json({ message: "Sign in as the couple to review wishes." });
    const body = req.body || {};
    if (Object.keys(body).some((key) => key !== "status") || !WISH_STATUSES.includes(body.status)) return res.status(400).json({ message: "Choose approve, hide, remove or restore." });
    if (!/^[a-f0-9]{24}$/.test(req.params.rsvpId)) return res.status(404).json({ message: "Wish not found." });
    const { wishes } = await coupleWishes(req.user.id);
    const wish = wishes.find((rsvp) => String(rsvp._id) === req.params.rsvpId);
    if (!wish) return res.status(404).json({ message: "Wish not found." });
    // Conditional on the same message: a guest edit in between needs a fresh review.
    const updated = await RSVP.findOneAndUpdate({ _id: wish._id, invitationId: wish.invitationId, message: wish.message }, { $set: { wishStatus: body.status } }, { returnDocument: "after" });
    if (!updated) return res.status(409).json({ message: "This wish changed. Reload and review it again." });
    res.json({ id: String(updated._id), status: updated.wishStatus });
  } catch (error) { res.status(500).json({ message: "Could not update the wish." }); }
});

// GET /api/invitations/slug/:slug/wishes — public endpoint to fetch wedding guest wishes
router.get("/slug/:slug/wishes", async (req, res) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  try {
    const invitation = await Invitation.findOne({ slug: req.params.slug });
    if (!invitation) {
      return res.status(404).json({ message: "Invitation not found" });
    }

    // Find all invitations belonging to the same couple
    const coupleInvitations = await Invitation.find({ userId: invitation.userId });
    const invitationIds = coupleInvitations.map(i => i._id);

    // Find all RSVPs for these invitations with messages and attending 'Yes'
    const RSVP = require("../models/RSVP");
    const wishes = await RSVP.find({
      invitationId: { $in: invitationIds },
    }).select("invitationId currentKey updatedAt guestName message attending createdAt wishStatus").sort(currentSort);

    // Moderation (December 2026): hidden and removed wishes never show; with approval on,
    // a wish waiting for review does not show either. Wishes from before keep showing.
    const couple = await User.findById(invitation.userId).select("wishSettings").lean();
    const approval = Boolean(couple?.wishSettings?.requireApproval);
    res.status(200).json(currentRsvps(wishes).filter((rsvp) => rsvp.attending === "Yes" && rsvp.message && wishShown(rsvp, approval))
      .map((rsvp) => ({ guestName: rsvp.guestName, message: rsvp.message, createdAt: rsvp.createdAt })));
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch wishes" });
  }
});

// GET /api/invitations/check-in/:token - QR scan preview for ushers
router.get("/check-in/:token", async (req, res) => {
  try {
    const invitation = await Invitation.findOne({ checkInToken: req.params.token }).populate(
      "userId",
      "partner1Name partner2Name weddingDate venue venueName checkInPinHash tier"
    );

    if (!invitation) {
      return res.status(404).json({ message: "Invalid or expired check-in QR code." });
    }

    if (!canUseCheckIn(invitation.userId)) {
      return res.status(403).json({ message: "Guest entry QR check-in is available on Plus and Pro plans." });
    }

    const seating = await withCheckInContext(invitation);

    res.status(200).json({
      invitationId: invitation._id,
      eventId: invitation.userId?._id || invitation.userId,
      checkInPinEnabled: Boolean(invitation.userId?.checkInPinHash),
      guestName: invitation.guestName,
      category: invitation.category,
      allowedGuests: invitation.allowedGuests,
      partySize: seating.partySize,
      tableName: seating.tableName,
      tableCapacity: seating.tableCapacity,
      seatNumber: seating.seatNumber,
      hasRSVPed: seating.hasRSVPed,
      checkedIn: invitation.checkedIn,
      checkedInAt: invitation.checkedInAt,
      couple: invitation.userId
        ? {
            partner1Name: invitation.userId.partner1Name,
            partner2Name: invitation.userId.partner2Name,
            weddingDate: invitation.userId.weddingDate,
            venue: invitation.userId.venueName || invitation.userId.venue,
          }
        : null,
    });
  } catch (error) {
    res.status(500).json({ message: "Failed to load check-in details", error: error.message });
  }
});

// POST /api/invitations/check-in/:token/access - validate event check-in PIN
router.post("/check-in/:token/access", async (req, res) => {
  try {
    const { pin } = req.body;
    const invitation = await Invitation.findOne({ checkInToken: req.params.token }).populate(
      "userId",
      "checkInPinHash checkInPinUpdatedAt tier"
    );

    if (!invitation || !invitation.userId) {
      return res.status(404).json({ message: "Invalid or expired check-in QR code." });
    }

    if (!canUseCheckIn(invitation.userId)) {
      return res.status(403).json({ message: "Guest entry QR check-in is available on Plus and Pro plans." });
    }

    if (!invitation.userId.checkInPinHash) {
      return res.status(403).json({ message: "This wedding has not enabled check-in PIN access yet." });
    }

    const isValidPin = await bcrypt.compare(String(pin || "").trim(), invitation.userId.checkInPinHash);
    if (!isValidPin) {
      return res.status(403).json({ message: "Invalid check-in PIN." });
    }

    res.status(200).json({
      message: "Check-in access granted.",
      accessToken: createCheckInAccessToken(invitation.userId._id, invitation.userId.checkInPinUpdatedAt),
      expiresIn: "18h",
      search: canUseAdvancedCheckIn(invitation.userId),
    });
  } catch (error) {
    res.status(500).json({ message: "Failed to validate check-in PIN", error: error.message });
  }
});

// POST /api/invitations/check-in/:token - mark a guest as checked in
router.post("/check-in/:token", async (req, res) => {
  try {
    const invitation = await Invitation.findOne({ checkInToken: req.params.token }).populate("userId", "tier");

    if (!invitation) {
      return res.status(404).json({ message: "Invalid or expired check-in QR code." });
    }

    if (!canUseCheckIn(invitation.userId)) {
      return res.status(403).json({ message: "Guest entry QR check-in is available on Plus and Pro plans." });
    }

    if (wrongEvent(req, invitation)) {
      return res.status(409).json({ message: "This QR code belongs to a different event." });
    }

    const eventUserId = invitation.userId?._id || invitation.userId;
    const { authUser, isOwner, isSuperAdmin, hasCheckInAccess, via } = await getCheckInAuthority(req, eventUserId);

    if (!isOwner && !isSuperAdmin && !hasCheckInAccess) {
      return res.status(403).json({ message: "Enter the event check-in PIN before checking in guests." });
    }

    if (invitation.checkedIn) {
      return res.status(200).json({ message: "Guest was already checked in.", duplicate: true, invitation: await withCheckInContext(invitation) });
    }

    const eligibilityIssue = await getCheckInEligibilityIssue(invitation);
    if (eligibilityIssue) {
      return res.status(409).json({ message: eligibilityIssue });
    }

    const updated = await markCheckedIn(invitation, { via, by: via === "pin" ? undefined : authUser?.id,
      note: via === "pin" ? "Checked in by usher PIN access." : "Checked in from authorized account." });
    if (!updated) {
      return res.status(200).json({ message: "Guest was already checked in.", duplicate: true, invitation: await withCheckInContext(await Invitation.findById(invitation._id)) });
    }

    res.status(200).json({ message: "Guest checked in successfully.", invitation: await withCheckInContext(updated) });
  } catch (error) {
    res.status(500).json({ message: "Failed to check in guest", error: error.message });
  }
});
// GET /api/invitations/check-in/organizer/summary - the couple's own check-in mode totals (Plus and Pro)
router.get("/check-in/organizer/summary", protect, async (req, res) => {
  try {
    const owner = await User.findById(req.user.id).select("tier partner1Name partner2Name");
    if (!owner) return res.status(404).json({ message: "User not found." });
    if (!canUseCheckIn(owner)) return res.status(403).json({ message: "Guest entry QR check-in is available on Plus and Pro plans." });
    const invitations = await Invitation.find({ userId: owner._id }).select("_id checkedIn checkedInVia allowedGuests").lean();
    const rsvps = currentRsvps(await RSVP.find({ invitationId: { $in: invitations.map((item) => item._id) } }).select("invitationId currentKey updatedAt attending numberOfGuests").sort(currentSort));
    const confirmed = new Map(rsvps.filter((item) => item.attending === "Yes").map((item) => [String(item.invitationId), item.numberOfGuests || 1]));
    const arrived = invitations.filter((item) => item.checkedIn);
    res.json({
      eventId: String(owner._id),
      title: [owner.partner1Name, owner.partner2Name].filter(Boolean).join(" & ") || "Your wedding",
      // The couple can search and check guests in by hand on Plus and Pro; staffMode (Pro)
      // adds seating and usher access.
      search: true,
      staffMode: canUseAdvancedCheckIn(owner),
      totals: {
        eligible: confirmed.size,
        checkedIn: arrived.length,
        expectedPeople: [...confirmed.values()].reduce((sum, value) => sum + value, 0),
        arrivedPeople: arrived.reduce((sum, item) => sum + (confirmed.get(String(item._id)) || 0), 0),
        byCouple: arrived.filter((item) => item.checkedInVia === "couple").length,
        byUsher: arrived.filter((item) => item.checkedInVia === "pin").length,
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Failed to load check-in totals" });
  }
});

// POST /api/invitations/check-in/staff/search - search guests for event-day check-in
router.post("/check-in/staff/search", async (req, res) => {
  try {
    const { eventId, query = "", status = "all" } = req.body;

    if (!eventId || !require("mongoose").isValidObjectId(eventId)) {
      return res.status(400).json({ message: "Event access is required for staff search." });
    }

    const eventOwner = await User.findById(eventId).select("tier");
    const hasCheckInAccess = await getStaffAuthority(req, eventId);
    if (!canUseStaffTools(eventOwner, hasCheckInAccess)) {
      return res.status(403).json(hasCheckInAccess?.via === "couple" ? { message: "Guest check-in is available on Plus and Pro plans." } : { message: "Usher guest search is included in Pro.", code: "USHER_SEARCH_PRO" });
    }
    if (!hasCheckInAccess) {
      return res.status(403).json({ message: "Enter the event check-in PIN before searching guests." });
    }

    const filter = { userId: eventId };
    const trimmedQuery = String(query || "").trim().slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (trimmedQuery) {
      filter.$or = [
        { guestName: { $regex: trimmedQuery, $options: "i" } },
        { phoneNumber: { $regex: trimmedQuery, $options: "i" } },
        { slug: { $regex: trimmedQuery, $options: "i" } },
        { category: { $regex: trimmedQuery, $options: "i" } },
      ];
    }
    if (status === "checked_in") filter.checkedIn = true;
    if (status === "not_checked_in") filter.checkedIn = { $ne: true };

    const invitations = await Invitation.find(filter)
      .select("guestName category allowedGuests phoneNumber slug hasRSVPed checkedIn checkedInAt checkedInVia checkInHistory")
      .sort({ checkedIn: 1, guestName: 1 })
      .limit(30);
    const tables = await Table.find({ userId: eventId }).select("name capacity assignedGuests");
    const invitationsWithSeating = invitations.map((invitation) => withCheckInContext(invitation, tables));

    res.status(200).json({ invitations: await Promise.all(invitationsWithSeating) });
  } catch (error) {
    res.status(500).json({ message: "Failed to search check-in guests", error: error.message });
  }
});

// POST /api/invitations/check-in/staff/:id - check in guest from staff search
router.post("/check-in/staff/:id", async (req, res) => {
  try {
    const invitation = await Invitation.findById(req.params.id);
    if (!invitation) {
      return res.status(404).json({ message: "Invitation not found." });
    }

    const eventOwner = await User.findById(invitation.userId).select("tier");
    const authority = await getStaffAuthority(req, invitation.userId);
    if (!canUseStaffTools(eventOwner, authority)) {
      return res.status(403).json({ message: authority?.via === "couple" ? "Guest check-in is available on Plus and Pro plans." : "Staff check-in mode is available on the Pro plan." });
    }
    if (!authority) {
      return res.status(403).json({ message: "Enter the event check-in PIN before checking in guests." });
    }

    if (invitation.checkedIn) {
      return res.status(200).json({ message: "Guest was already checked in.", duplicate: true, invitation: await withCheckInContext(invitation) });
    }

    const eligibilityIssue = await getCheckInEligibilityIssue(invitation);
    if (eligibilityIssue) {
      return res.status(409).json({ message: eligibilityIssue });
    }

    const updated = await markCheckedIn(invitation, { ...authority, note: authority.via === "couple" ? "Checked in by the couple in check-in mode." : "Checked in from staff mode." });
    if (!updated) {
      return res.status(200).json({ message: "Guest was already checked in.", duplicate: true, invitation: await withCheckInContext(await Invitation.findById(invitation._id)) });
    }

    res.status(200).json({ message: "Guest checked in successfully.", invitation: await withCheckInContext(updated) });
  } catch (error) {
    res.status(500).json({ message: "Failed to check in guest", error: error.message });
  }
});

// PATCH /api/invitations/check-in/staff/:id/undo - undo staff check-in mistake
router.patch("/check-in/staff/:id/undo", async (req, res) => {
  try {
    const invitation = await Invitation.findById(req.params.id);
    if (!invitation) {
      return res.status(404).json({ message: "Invitation not found." });
    }

    const eventOwner = await User.findById(invitation.userId).select("tier");
    const authority = await getStaffAuthority(req, invitation.userId);
    if (!canUseStaffTools(eventOwner, authority)) {
      return res.status(403).json({ message: authority?.via === "couple" ? "Guest check-in is available on Plus and Pro plans." : "Staff check-in undo is available on the Pro plan." });
    }
    if (!authority) {
      return res.status(403).json({ message: "Enter the event check-in PIN before undoing check-ins." });
    }

    const updated = invitation.checkedIn && await markReset(invitation, { ...authority, note: authority.via === "couple" ? "Check-in undone by the couple in check-in mode." : "Check-in undone from staff mode." });
    if (!updated) {
      return res.status(200).json({ message: "Guest is already marked as not checked in.", invitation: await withCheckInContext(await Invitation.findById(invitation._id)) });
    }

    res.status(200).json({ message: "Guest check-in has been undone.", invitation: await withCheckInContext(updated) });
  } catch (error) {
    res.status(500).json({ message: "Failed to undo check-in", error: error.message });
  }
});
// --- PROTECTED: All routes below require login -------------------------------

// Create invitation
router.post("/", protect, async (req, res) => {
  try {
    const { guestName, greeting, customMessage, allowedGuests, category, phoneNumber, senderGroup } =
      req.body;

    if (!guestName || !greeting || !customMessage) {
      return res.status(400).json({
        message: "Guest name, greeting, and custom message are required.",
      });
    }

    if (customMessage.trim().length > 170) {
      return res.status(400).json({
        message: "Personal message cannot be more than 170 characters.",
      });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const party = allowedGuests === undefined || allowedGuests === null || allowedGuests === "" ? 1 : Number(allowedGuests);
    if (!Number.isInteger(party) || party < 1 || party > 500) return res.status(400).json({ message: "Party size must be a whole number from 1 to 500." });

    let slug = createSlug(guestName);
    const existing = await Invitation.findOne({ slug });
    if (existing) {
      slug = `${slug}-${Date.now()}`;
    }

    // Limit check based on tier: links for plans bought before unified limits, people after (D3).
    // Counted and written under the account's guest lock, so parallel requests cannot overrun it.
    let limitMessage = null;
    const invitation = await withAccountGuestLock(req.user.id, async (session) => {
      limitMessage = checkNewInvitations(user, await Invitation.find({ userId: req.user.id }).select("allowedGuests").session(session).lean(), [{ allowedGuests: party }]);
      if (limitMessage) return null;
      const [created] = await Invitation.create([{
      userId: req.user.id,
      createdBy: req.user.id,
      guestName,
      slug,
      greeting,
      customMessage,
      allowedGuests: party,
      category: normalizeGuestCategory(category),
      phoneNumber: phoneNumber || "",
      senderGroup: senderGroup || "general",
      createdByPartner: senderGroup || "general",
      checkInToken: createCheckInToken(),
      }], { session });
      return created;
    });
    if (limitMessage) return res.status(403).json({ message: limitMessage, code: "GUEST_LIMIT_REACHED" });

    res.status(201).json({
      message: "Invitation created successfully",
      data: invitation,
      link: `/invite/${invitation.slug}`,
    });
  } catch (error) {
    res
      .status(500)
      .json({ message: "Failed to create invitation", error: error.message });
  }
});

// Bulk Create invitations (CSV import): every paid plan, Classic included (20 Dec 2026)
router.post("/bulk", protect, async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    if (Object.keys(body).some((key) => !["guests", "defaultGreeting", "defaultCustomMessage", "dryRun"].includes(key))) return res.status(400).json({ message: "Unexpected request fields." });
    const { guests, defaultGreeting, defaultCustomMessage } = body;
    if (!Array.isArray(guests) || guests.length === 0) {
      return res.status(400).json({ message: "An array of guests is required." });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    if (!["free", "plus", "pro"].includes(user.tier)) {
      return res.status(403).json({ message: "Choose a plan to activate your wedding workspace before importing guests." });
    }

    // Every row is checked here (December 2026): validation, duplicates and capacity, the
    // same rules as the event CSV import. dryRun returns the review without saving.
    const { analyseLegacy } = require("../utils/legacyGuestImport");
    const reviewAgainst = (existing) => {
      const review = analyseLegacy(guests, existing, { cleanPhone: cleanWhatsAppNumber, normalizeCategory: normalizeGuestCategory, defaultGreeting, defaultCustomMessage });
      const capacity = capacitySummary(user, existing, review.ready.map((row) => ({ allowedGuests: row.allowedGuests })));
      const summary = { ...review.summary, fits: capacity.fits, limitMessage: capacity.limitMessage, capacity };
      const rows = review.rows.map(({ row, guestName, allowedGuests, category, phoneNumber, senderGroup, status, issues, warnings }) => ({ row, guestName, allowedGuests, category, phoneNumber, senderGroup, status, issues, warnings }));
      return { review, summary, rows };
    };
    if (body.dryRun === true) {
      const { rows, summary } = reviewAgainst(await Invitation.find({ userId: req.user.id }).select("guestName phoneNumber allowedGuests").lean());
      return res.status(200).json({ rows, summary });
    }

    // Review again and insert under the account's guest lock: the whole import is saved or
    // none of it is, and simultaneous imports or additions cannot pass the plan limit together.
    let refusal = null, outcome = null;
    const result = await withAccountGuestLock(req.user.id, async (session) => {
    const { review, summary, rows } = reviewAgainst(await Invitation.find({ userId: req.user.id }).select("guestName phoneNumber allowedGuests").session(session).lean());
    outcome = { rows };
    if (!review.ready.length) { refusal = { status: 400, body: { message: "Nothing to import. Every row has a problem or is already on your guest list.", rows, summary } }; return null; }
    if (!summary.fits) { refusal = { status: 403, body: { message: summary.limitMessage, code: "GUEST_LIMIT_REACHED", rows, summary } }; return null; }
    const createdInvitations = [];
    const now = Date.now();
    for (const [i, row] of review.ready.entries()) {
      let slug = createSlug(row.guestName);
      // To prevent bulk collisions, append unique timestamps for duplicates
      const taken = await Invitation.findOne({ slug }).session(session);
      if (taken || createdInvitations.some(ci => ci.slug === slug)) {
        slug = `${slug}-${now}-${i}`;
      }
      createdInvitations.push({
        userId: req.user.id,
        createdBy: req.user.id,
        guestName: row.guestName,
        slug,
        greeting: row.greeting,
        customMessage: row.customMessage,
        allowedGuests: row.allowedGuests,
        category: row.category,
        phoneNumber: row.phoneNumber,
        whatsappStatus: row.phoneNumber ? "not_sent" : "missing_number",
        senderGroup: row.senderGroup,
        createdByPartner: row.senderGroup,
        checkInToken: createCheckInToken(),
      });
    }

    return Invitation.insertMany(createdInvitations, { session, ordered: true });
    });
    if (refusal) return res.status(refusal.status).json(refusal.body);
    const skipped = outcome.rows.filter((row) => row.status !== "ready");
    res.status(201).json({
      message: `Imported ${result.length} invitation${result.length === 1 ? "" : "s"}${skipped.length ? `. ${skipped.length} row${skipped.length === 1 ? " was" : "s were"} skipped` : ""}.`,
      count: result.length,
      skipped: skipped.map(({ row, guestName, status, issues }) => ({ row, guestName, status, issues })),
      data: result,
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    res.status(500).json({ message: "Bulk import failed. Please try again." });
  }
});

// Get all invitations for logged-in user
router.get("/", protect, async (req, res) => {
  try {
    const invitations = await Invitation.find({ userId: req.user.id }).sort({
      createdAt: -1,
    });
    await Promise.all(invitations.map((inv) => ensureInvitationCheckInToken(inv)));

    const respondedIds = new Set((await RSVP.distinct("invitationId", { invitationId: { $in: invitations.map((inv) => inv._id) } })).map(String));
    const updatedInvitations = invitations.map(inv => {
      const doc = inv.toObject();
      doc.hasRSVPed = respondedIds.has(String(inv._id));
      if (!doc.senderGroup) doc.senderGroup = "general";
      if (!doc.whatsappStatus) {
        doc.whatsappStatus = doc.phoneNumber ? "not_sent" : "missing_number";
      }
      return doc;
    });
    res.status(200).json(updatedInvitations);
  } catch (error) {
    res
      .status(500)
      .json({ message: "Failed to fetch invitations", error: error.message });
  }
});

// Reset guest check-in status (owner only)
router.patch("/:id/check-in/reset", protect, async (req, res) => {
  try {
    const invitation = await Invitation.findOne({
      _id: req.params.id,
      userId: req.user.id,
    });

    if (!invitation) {
      return res.status(404).json({ message: "Invitation not found" });
    }

    const user = await User.findById(req.user.id).select("tier");
    if (!canUseCheckIn(user)) {
      return res.status(403).json({ message: "Check-in reset controls are available on Plus and Pro plans." });
    }

    if (!invitation.checkedIn) {
      return res.status(200).json({ message: "Guest is already marked as not checked in.", invitation });
    }

    invitation.checkedIn = false;
    invitation.checkedInAt = undefined;
    invitation.checkedInBy = undefined;
    invitation.checkedInVia = "unknown";
    invitation.checkInHistory.push({
      action: "reset",
      at: new Date(),
      via: "couple",
      by: req.user.id,
      note: "Check-in reset from couple dashboard.",
    });
    await invitation.save();

    res.status(200).json({ message: "Guest check-in has been reset.", invitation });
  } catch (error) {
    res.status(500).json({ message: "Failed to reset check-in", error: error.message });
  }
});
// Update invitation (owner only)
router.put("/:id", protect, requireActiveWorkspace, async (req, res) => {
  try {
    const invitation = await Invitation.findOne({
      _id: req.params.id,
      userId: req.user.id,
    });

    if (!invitation) {
      return res.status(404).json({ message: "Invitation not found" });
    }

    // Only these fields can be edited from the dashboard. Everything else on a guest link
    // (owner, slug, check-in token and history, RSVP state, WhatsApp delivery records,
    // revision counters) is set by the server alone, so it is never read from the request.
    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
    const changes = {};
    for (const [key, limit] of [["guestName", 120], ["greeting", 120], ["customMessage", 170], ["phoneNumber", 32]]) {
      if (body[key] === undefined) continue;
      if (typeof body[key] !== "string") return res.status(400).json({ message: `Check the ${key === "customMessage" ? "personal message" : key === "phoneNumber" ? "phone number" : key === "guestName" ? "guest name" : "greeting"}.` });
      const value = body[key].trim();
      if (key === "customMessage" && value.length > 170) return res.status(400).json({ message: "Personal message cannot be more than 170 characters." });
      if (value.length > limit) return res.status(400).json({ message: "That entry is too long." });
      if (key !== "phoneNumber" && !value) return res.status(400).json({ message: "Guest name, greeting, and custom message are required." });
      changes[key] = value;
    }
    if (body.category !== undefined) changes.category = normalizeGuestCategory(body.category);
    if (body.senderGroup !== undefined) {
      if (!["bride", "groom", "both", "general"].includes(body.senderGroup)) return res.status(400).json({ message: "Choose who this guest is sent by." });
      changes.senderGroup = body.senderGroup; changes.createdByPartner = body.senderGroup;
    }
    if (body.allowedGuests !== undefined) {
      const allowed = Number(body.allowedGuests);
      if (!Number.isInteger(allowed) || allowed < 1 || allowed > 500) return res.status(400).json({ message: "Party size must be a whole number from 1 to 500." });
      changes.allowedGuests = allowed;
    }

    // A larger party counts against people-counted plans (D3). Checked and saved under the
    // account's guest lock so parallel edits and additions cannot overrun the limit.
    let partyMessage = null;
    const updated = await withAccountGuestLock(req.user.id, async (session) => {
      if (changes.allowedGuests !== undefined && changes.allowedGuests > (invitation.allowedGuests || 1)) {
        const owner = await User.findById(req.user.id).select("tier planLimitModel plusOnePolicy").session(session).lean();
        partyMessage = owner && checkPartyChange(owner, await Invitation.find({ userId: req.user.id }).select("allowedGuests").session(session).lean(), req.params.id, changes.allowedGuests);
        if (partyMessage) return null;
      }
      return Invitation.findOneAndUpdate(
        { _id: invitation._id, userId: req.user.id },
        { $set: changes },
        { new: true, runValidators: true, session },
      );
    });
    if (partyMessage) return res.status(403).json({ message: partyMessage, code: "GUEST_LIMIT_REACHED" });

    res
      .status(200)
      .json({ message: "Invitation updated successfully", data: updated });
  } catch (error) {
    res
      .status(500)
      .json({ message: "Failed to update invitation", error: error.message });
  }
});

// Delete invitation (owner only)
router.delete("/:id", protect, async (req, res) => {
  try {
    const invitation = await Invitation.findOneAndDelete({
      _id: req.params.id,
      userId: req.user.id,
    });

    if (!invitation) {
      return res.status(404).json({ message: "Invitation not found" });
    }

    await RSVP.deleteMany({ invitationId: invitation._id });

    res.status(200).json({ message: "Invitation deleted successfully" });
  } catch (error) {
    res
      .status(500)
      .json({ message: "Failed to delete invitation", error: error.message });
  }
});

// Update single invitation's WhatsApp status
router.patch("/:id/whatsapp-status", protect, requireProWorkspace, async (req, res) => {
  try {
    const invitation = await Invitation.findOne({
      _id: req.params.id,
      userId: req.user.id,
    });

    if (!invitation) {
      return res.status(404).json({ message: "Invitation not found" });
    }

    const { whatsappStatus, whatsappSentBy } = req.body;
    
    if (whatsappStatus) {
      if (!["not_sent", "ready", "queued", "sent", "delivered", "read", "failed", "missing_number"].includes(whatsappStatus)) {
        return res.status(400).json({ message: "Invalid WhatsApp status value." });
      }
      invitation.whatsappStatus = whatsappStatus;
      if (whatsappStatus === "sent") {
        invitation.whatsappSentAt = new Date();
        invitation.whatsappSentBy = whatsappSentBy || req.user.email || "user";
        invitation.whatsappProvider = "manual";
        invitation.whatsappFailureReason = "";
      } else {
        invitation.whatsappSentAt = undefined;
        invitation.whatsappSentBy = undefined;
        invitation.whatsappMessageId = undefined;
        invitation.whatsappDeliveredAt = undefined;
        invitation.whatsappReadAt = undefined;
        invitation.whatsappFailedAt = undefined;
        invitation.whatsappFailureReason = "";
      }
    }

    await invitation.save();
    res.status(200).json({ message: "WhatsApp status updated successfully", data: invitation });
  } catch (error) {
    res.status(500).json({ message: "Failed to update WhatsApp status", error: error.message });
  }
});

// Update single invitation's sender group
router.patch("/:id/sender-group", protect, requireActiveWorkspace, async (req, res) => {
  try {
    const invitation = await Invitation.findOne({
      _id: req.params.id,
      userId: req.user.id,
    });

    if (!invitation) {
      return res.status(404).json({ message: "Invitation not found" });
    }

    const { senderGroup } = req.body;
    if (senderGroup) {
      if (!["bride", "groom", "both", "general"].includes(senderGroup)) {
        return res.status(400).json({ message: "Invalid sender group" });
      }
      invitation.senderGroup = senderGroup;
      invitation.createdByPartner = senderGroup;
    }

    await invitation.save();
    res.status(200).json({ message: "Sender group updated successfully", data: invitation });
  } catch (error) {
    res.status(500).json({ message: "Failed to update sender group", error: error.message });
  }
});

// Bulk update sender group for selected invitations
router.post("/bulk-update-sender-group", protect, requireActiveWorkspace, async (req, res) => {
  try {
    const { invitationIds, senderGroup } = req.body;
    if (!Array.isArray(invitationIds) || invitationIds.length === 0) {
      return res.status(400).json({ message: "An array of invitation IDs is required." });
    }
    if (!["bride", "groom", "both", "general"].includes(senderGroup)) {
      return res.status(400).json({ message: "Invalid sender group value." });
    }

    await Invitation.updateMany(
      { _id: { $in: invitationIds }, userId: req.user.id },
      { $set: { senderGroup, createdByPartner: senderGroup } }
    );

    res.status(200).json({ message: `Successfully updated sender group to '${senderGroup}' for ${invitationIds.length} invitations.` });
  } catch (error) {
    res.status(500).json({ message: "Failed to bulk update sender group", error: error.message });
  }
});

module.exports = router;








