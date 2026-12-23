const express = require("express");
const { mediaStorage, prepareGalleryPhoto, prepareImage, prepareAudio } = require("../services/mediaStorage");
const { mediaUrlProblem } = require("../utils/mediaPolicy");
const { parseWeddingSitePatch } = require("../utils/weddingSite");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const rateLimit = require("express-rate-limit");
const User = require("../models/User");
const { protect } = require("../middleware/auth");
const { sendTransactionalEmail, isEmailConfigured } = require("../services/transactionalEmail");
const { sendHoneymoonGoalReachedNotification } = require("../utils/email");
const axios = require("axios");
const { splitCharge } = require("../utils/paystackAmount");
const { PLAN_PRICES_NGN, PRICING_VERSION, PRICING_CUTOVER_AT, quoteSignature, planPaymentMatches, legacyPlanQuote } = require("../utils/planPricing");
const { applyLegacyPlanPayment } = require("../services/legacyPlanPayments");
const { eraseAccount } = require("../services/accountDeletion");
const cloudinary = require("cloudinary").v2;
const mongoose = require("mongoose");
const { devPaymentBypassAllowed } = require("../utils/runtimeSafety");
const {
  applyWhatsAppSendPackPurchase,
  getWhatsAppSendPack,
} = require("../utils/whatsappCredits");

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const router = express.Router();

const getPaystackSecretKey = () => {
  const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secretKey || !secretKey.startsWith("sk_")) {
    const error = new Error("Paystack is not configured.");
    error.statusCode = 503;
    throw error;
  }
  return secretKey;
};

const matchesPaystackMode = (secretKey, transaction) => {
  const expectedDomain = secretKey.startsWith("sk_test_") ? "test" : "live";
  return !transaction.domain || transaction.domain === expectedDomain;
};

const hasValidPaystackSignature = (payload, signature, secretKey) => {
  if (typeof signature !== "string") return false;
  const expected = crypto
    .createHmac("sha512", secretKey)
    .update(JSON.stringify(payload))
    .digest("hex");
  if (signature.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
};

// ── Rate limiters ─────────────────────────────────────────────────────────────
// These protect sensitive auth routes from spam, brute-force attempts, and abuse.

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 8, // 8 login attempts per IP every 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many login attempts. Please wait 15 minutes and try again.",
  },
});

const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5, // 5 signup attempts per IP every hour
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many signup attempts. Please try again later.",
  },
});

const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 3, // 3 password reset requests per IP every 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many password reset requests. Please wait 15 minutes and try again.",
  },
});

const resetPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 reset attempts per IP every 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many password reset attempts. Please wait 15 minutes and try again.",
  },
});


const normalizePublicImageUrl = (url) => {
  if (typeof url !== "string" || !url.startsWith("/")) return url || "";
  return url.replace(/\.(png|jpe?g)$/i, ".webp");
};

const normalizeProfilePhone = (phone) => {
  if (!phone) return "";
  const raw = String(phone).trim();
  let cleaned = raw.replace(/[\s+\-()]/g, "");
  if (raw.startsWith("00")) {
    cleaned = cleaned.replace(/^00/, "");
  }
  if (/^0\d{10}$/.test(cleaned)) {
    cleaned = `234${cleaned.slice(1)}`;
  }
  return cleaned.length >= 7 && /^\d+$/.test(cleaned) ? cleaned : "";
};

const normalizeCustomTextColors = (colors = {}) => {
  const allowed = ["title", "subtitle", "coupleNames", "greeting", "message", "details", "reception", "colors"];
  return allowed.reduce((acc, key) => {
    const value = colors?.[key];
    acc[key] = typeof value === "string" ? value.trim() : "";
    return acc;
  }, {});
};

// The original dashboard's card designs. Every plan may use any of them.
const INVITATION_CARD_THEMES = ["floral", "minimalist", "navy", "stardust", "forest", "plain", "custom"];

// Page backgrounds behind the guest page (a Plus and Pro feature, separate from invitation designs).
const PLUS_CARD_BACKGROUNDS = [
  "/templates/template_free_1.webp",
  "/templates/template_plus_1.webp",
  "/templates/Blush Pink Watercolor.webp",
  "/templates/Cream Floral Elegance.webp",
  "/templates/Emerald Eucalyptus Frame.webp",
  "/templates/Royal Navy Lace Accent.webp",
  "/templates/elegant_gold_frame_with_navy_backdrop.webp",
  "/templates/Elegant purple and silver floral.webp",
];

// Gallery heading, layout, visibility and captions on the original dashboard. Every paid plan
// (Classic, Plus, Pro) can change them; unpaid accounts keep what they have. Returns an error, or null when applied.
const applyGalleryDetails = (user, { gallerySettings, galleryCaptions }) => {
  const settings = gallerySettings === undefined ? undefined : gallerySettings;
  if (settings !== undefined && settings !== null && (typeof settings !== "object" || Array.isArray(settings))) return { status: 400, message: "Check the gallery settings." };
  if (galleryCaptions !== undefined && galleryCaptions !== null && !Array.isArray(galleryCaptions)) return { status: 400, message: "Check the gallery captions." };
  const clean = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
  const nextSettings = settings ? {
    ...(settings.visible === false ? { hidden: true } : {}),
    ...(clean(settings.heading, 60) ? { heading: clean(settings.heading, 60) } : {}),
    ...(clean(settings.subheading, 120) ? { subheading: clean(settings.subheading, 120) } : {}),
    ...(["grid", "masonry"].includes(settings.layout) ? { layout: settings.layout } : {}),
  } : undefined;
  const photos = new Set(user.galleryPhotos || []);
  const nextCaptions = Array.isArray(galleryCaptions) ? galleryCaptions
    .filter((item) => item && typeof item.url === "string" && photos.has(item.url) && clean(item.caption, 140))
    .map((item) => ({ url: item.url, caption: clean(item.caption, 140) })) : galleryCaptions === null ? [] : undefined;
  const same = (a, b) => JSON.stringify(a || {}) === JSON.stringify(b || {});
  const current = user.gallerySettings?.toObject ? user.gallerySettings.toObject() : user.gallerySettings;
  const currentCaptions = (user.galleryCaptions || []).map((item) => ({ url: item.url, caption: item.caption }));
  const changed = (nextSettings !== undefined && !same(nextSettings, current)) || (nextCaptions !== undefined && !same(nextCaptions, currentCaptions));
  if (!changed) return null;
  if (!["free", "plus", "pro"].includes(user.tier)) return { status: 403, message: "Choose a plan to change the gallery. Existing gallery photos are preserved." };
  if (nextSettings !== undefined) user.gallerySettings = Object.keys(nextSettings).length ? nextSettings : undefined;
  if (nextCaptions !== undefined) user.galleryCaptions = nextCaptions.length ? nextCaptions : undefined;
  return null;
};

// Guest page options: ornament colours, maps and directions are open on every plan; hiding
// the "Made with VowLink" footer needs a paid plan (Classic, Plus or Pro).
const PAID_TIERS = ["free", "plus", "pro"];
const applyGuestPage = (user, guestPage) => {
  if (!guestPage || typeof guestPage !== "object" || Array.isArray(guestPage) || Object.keys(guestPage).some((key) => !["colours", "directions", "footer"].includes(key))) return { status: 400, message: "Check the guest page options." };
  const current = user.guestPage?.toObject ? user.guestPage.toObject() : { ...(user.guestPage || {}) };
  const next = { ...current };
  for (const key of ["colours", "directions"]) {
    if (guestPage[key] === undefined) continue;
    if (typeof guestPage[key] !== "boolean") return { status: 400, message: "Check the guest page options." };
    next[key] = guestPage[key];
  }
  if (guestPage.footer !== undefined) {
    if (!["shown", "hidden"].includes(guestPage.footer)) return { status: 400, message: "Check the guest page options." };
    if (guestPage.footer === "hidden" && current.footer !== "hidden" && !PAID_TIERS.includes(user.tier)) return { status: 402, message: "Choose a plan to hide the Made with VowLink footer." };
    next.footer = guestPage.footer;
  }
  if (JSON.stringify(next) !== JSON.stringify(current)) user.guestPage = next;
  return null;
};

// Gallery photos per plan (December 2026, after server-side optimization): Classic 3, Plus 10,
// Pro 25. A couple who already has more photos than their plan allows keeps them all.
const normalizeGalleryLimit = (tier) => {
  if (tier === "pro") return 25;
  if (tier === "plus") return 10;
  if (tier === "free") return 3;
  return 0;
};
const galleryAllowance = (user) => Math.max(normalizeGalleryLimit(user.tier), (user.galleryPhotos || []).length);
// The saved gallery list: photos already in it, or ones this couple uploaded through the
// optimized gallery route. Returns an error, or null when applied.
const applyGalleryPhotos = (user, galleryPhotos) => {
  if (galleryPhotos === undefined) return null;
  if (!Array.isArray(galleryPhotos) || galleryPhotos.some((url) => typeof url !== "string")) return { status: 400, message: "Check the gallery photos." };
  const next = [...new Set(galleryPhotos)];
  if (JSON.stringify(next) === JSON.stringify(user.galleryPhotos || [])) return null;
  const known = new Set([...(user.galleryPhotos || []), ...(user.galleryUploads || []).map((item) => item.url)]);
  if (next.some((url) => !known.has(url))) return { status: 400, message: "Add gallery photos by uploading them in Gallery & Memories." };
  if (normalizeGalleryLimit(user.tier) === 0 && next.some((url) => !(user.galleryPhotos || []).includes(url))) return { status: 403, message: "Choose a plan to add gallery photos. Existing gallery photos are preserved." };
  const limit = galleryAllowance(user);
  if (next.length > limit) return { status: 409, message: `Your plan includes ${limit} gallery photos. Remove one first.` };
  user.galleryPhotos = next;
  return null;
};

// ── Token helpers ─────────────────────────────────────────────────────────────
const userPayload = (user) => user.accountMode === "events" ? require("../utils/accountSession").identityClaims(user) : ({
  id: user._id,
  partner1Name: user.partner1Name,
  partner2Name: user.partner2Name,
  couplePhone: user.couplePhone || "",
  email: user.email,
  weddingDate: user.weddingDate,
  weddingTime: user.weddingTime,
  rsvpDeadline: user.rsvpDeadline,
  venue: user.venue,
  venueName: user.venueName || "",
  receptionLocation: user.receptionLocation || "",
  receptionName: user.receptionName || "",
  weddingColors: user.weddingColors || [],
  dressCode: user.dressCode || "",
  plusOnePolicy: user.plusOnePolicy || "invitation_only",
  kidsAllowed: typeof user.kidsAllowed === "boolean" ? user.kidsAllowed : true,
  tier: user.tier || "unpaid",
  planLimitModel: user.planLimitModel === "people" ? "people" : undefined,
  cardTheme: user.cardTheme || "floral",
  defaultGuestTheme: ["dark", "light", "system"].includes(user.defaultGuestTheme) ? user.defaultGuestTheme : "dark",
  customTextColor: user.customTextColor || "#1A2E4A",
  customTextColors: normalizeCustomTextColors(user.customTextColors),
  userHasCustomTextColor: typeof user.userHasCustomTextColor === "boolean" ? user.userHasCustomTextColor : false,
  customFontFamily: user.customFontFamily || "classic",
  customVerticalOffset: typeof user.customVerticalOffset === "number" ? user.customVerticalOffset : 0,
  customTextSize: typeof user.customTextSize === "number" ? user.customTextSize : 1.0,
  customTextSizeTitle: typeof user.customTextSizeTitle === "number" ? user.customTextSizeTitle : 1.0,
  customTextSizeSubtitle: typeof user.customTextSizeSubtitle === "number" ? user.customTextSizeSubtitle : 1.0,
  customTextSizeCoupleNames: typeof user.customTextSizeCoupleNames === "number" ? user.customTextSizeCoupleNames : 1.0,
  customTextSizeGreeting: typeof user.customTextSizeGreeting === "number" ? user.customTextSizeGreeting : 1.0,
  customTextSizeMessage: typeof user.customTextSizeMessage === "number" ? user.customTextSizeMessage : 1.0,
  customTextSizeDetails: typeof user.customTextSizeDetails === "number" ? user.customTextSizeDetails : 1.0,
  customTextSizeReception: typeof user.customTextSizeReception === "number" ? user.customTextSizeReception : 1.0,
  customTextSizeColors: typeof user.customTextSizeColors === "number" ? user.customTextSizeColors : 1.0,
  customTextBoldness: user.customTextBoldness || "normal",
  coupleOverlayOpacity: typeof user.coupleOverlayOpacity === "number" ? user.coupleOverlayOpacity : 0.45,
  musicUrl: user.musicUrl || "",
  shortlistedVenues: user.shortlistedVenues || [],
  role: require("../utils/adminAccess").isAdmin(user) ? "admin" : "user",
  adminPermissions: require("../utils/adminAccess").permissionsFor(user),
  customTextAlign: user.customTextAlign || "center",
  userHasCustomAlignment: typeof user.userHasCustomAlignment === "boolean" ? user.userHasCustomAlignment : false,
  customHorizontalOffset: typeof user.customHorizontalOffset === "number" ? user.customHorizontalOffset : 0,
  smartLayoutEnabled: typeof user.smartLayoutEnabled === "boolean" ? user.smartLayoutEnabled : true,
  registryEnabled: typeof user.registryEnabled === "boolean" ? user.registryEnabled : false,
  registryBankName: user.registryBankName || "",
  registryAccountName: user.registryAccountName || "",
  registryAccountNumber: user.registryAccountNumber || "",
  registryNotes: user.registryNotes || "",
  honeymoonFundTarget: typeof user.honeymoonFundTarget === "number" ? user.honeymoonFundTarget : 0,
  honeymoonFundCurrent: typeof user.honeymoonFundCurrent === "number" ? user.honeymoonFundCurrent : 0,
  whatsappCloudIncludedSends: typeof user.whatsappCloudIncludedSends === "number" ? user.whatsappCloudIncludedSends : 100,
  whatsappCloudExtraSends: typeof user.whatsappCloudExtraSends === "number" ? user.whatsappCloudExtraSends : 0,
  whatsappCloudSendsUsed: typeof user.whatsappCloudSendsUsed === "number" ? user.whatsappCloudSendsUsed : 0,
});

const generateAccessToken = (user) =>
  jwt.sign(userPayload(user), process.env.JWT_SECRET, { expiresIn: "1h" });

const generateRefreshToken = (userId) =>
  jwt.sign({ id: userId }, process.env.JWT_REFRESH_SECRET, {
    expiresIn: "30d",
  });

const userPublic = (user) => user.accountMode === "events" ? require("../utils/accountSession").accountPublic(user) : ({
  id: user._id,
  weddingLifecycle: require("../utils/weddingLifecycle").publicStatus(user),
  partner1Name: user.partner1Name,
  partner2Name: user.partner2Name,
  couplePhone: user.couplePhone || "",
  email: user.email,
  weddingDate: user.weddingDate,
  weddingTime: user.weddingTime,
  rsvpDeadline: user.rsvpDeadline,
  venue: user.venue,
  venueName: user.venueName || "",
  receptionLocation: user.receptionLocation || "",
  receptionName: user.receptionName || "",
  weddingColors: user.weddingColors || [],
  dressCode: user.dressCode || "",
  plusOnePolicy: user.plusOnePolicy || "invitation_only",
  kidsAllowed: typeof user.kidsAllowed === "boolean" ? user.kidsAllowed : true,
  tier: user.tier || "unpaid",
  planLimitModel: user.planLimitModel === "people" ? "people" : undefined,
  // NOTE: galleryPhotos, customCardBg, couplePhotoUrl are intentionally excluded here.
  // They can be large base64 strings (MBs) that crash localStorage.setItem() with QuotaExceededError.
  // These are fetched separately by the settings page via GET /api/auth/me.
  cardTheme: user.cardTheme || "floral",
  defaultGuestTheme: ["dark", "light", "system"].includes(user.defaultGuestTheme) ? user.defaultGuestTheme : "dark",
  customTextColor: user.customTextColor || "#1A2E4A",
  customTextColors: normalizeCustomTextColors(user.customTextColors),
  userHasCustomTextColor: typeof user.userHasCustomTextColor === "boolean" ? user.userHasCustomTextColor : false,
  customFontFamily: user.customFontFamily || "classic",
  customVerticalOffset: typeof user.customVerticalOffset === "number" ? user.customVerticalOffset : 0,
  customTextSize: typeof user.customTextSize === "number" ? user.customTextSize : 1.0,
  customTextSizeTitle: typeof user.customTextSizeTitle === "number" ? user.customTextSizeTitle : 1.0,
  customTextSizeSubtitle: typeof user.customTextSizeSubtitle === "number" ? user.customTextSizeSubtitle : 1.0,
  customTextSizeCoupleNames: typeof user.customTextSizeCoupleNames === "number" ? user.customTextSizeCoupleNames : 1.0,
  customTextSizeGreeting: typeof user.customTextSizeGreeting === "number" ? user.customTextSizeGreeting : 1.0,
  customTextSizeMessage: typeof user.customTextSizeMessage === "number" ? user.customTextSizeMessage : 1.0,
  customTextSizeDetails: typeof user.customTextSizeDetails === "number" ? user.customTextSizeDetails : 1.0,
  customTextSizeReception: typeof user.customTextSizeReception === "number" ? user.customTextSizeReception : 1.0,
  customTextSizeColors: typeof user.customTextSizeColors === "number" ? user.customTextSizeColors : 1.0,
  customTextBoldness: user.customTextBoldness || "normal",
  coupleOverlayOpacity: typeof user.coupleOverlayOpacity === "number" ? user.coupleOverlayOpacity : 0.45,
  musicUrl: user.musicUrl || "",
  customShareMessage: user.customShareMessage || "",
  shortlistedVenues: user.shortlistedVenues || [],
  pageBgTemplate: user.pageBgTemplate || "",
  role: require("../utils/adminAccess").isAdmin(user) ? "admin" : "user",
  adminPermissions: require("../utils/adminAccess").permissionsFor(user),
  customTextAlign: user.customTextAlign || "center",
  userHasCustomAlignment: typeof user.userHasCustomAlignment === "boolean" ? user.userHasCustomAlignment : false,
  customHorizontalOffset: typeof user.customHorizontalOffset === "number" ? user.customHorizontalOffset : 0,
  smartLayoutEnabled: typeof user.smartLayoutEnabled === "boolean" ? user.smartLayoutEnabled : true,
  registryEnabled: typeof user.registryEnabled === "boolean" ? user.registryEnabled : false,
  registryBankName: user.registryBankName || "",
  registryAccountName: user.registryAccountName || "",
  registryAccountNumber: user.registryAccountNumber || "",
  registryNotes: user.registryNotes || "",
  honeymoonFundTarget: typeof user.honeymoonFundTarget === "number" ? user.honeymoonFundTarget : 0,
  honeymoonFundCurrent: typeof user.honeymoonFundCurrent === "number" ? user.honeymoonFundCurrent : 0,
  whatsappCloudIncludedSends: typeof user.whatsappCloudIncludedSends === "number" ? user.whatsappCloudIncludedSends : 100,
  whatsappCloudExtraSends: typeof user.whatsappCloudExtraSends === "number" ? user.whatsappCloudExtraSends : 0,
  whatsappCloudSendsUsed: typeof user.whatsappCloudSendsUsed === "number" ? user.whatsappCloudSendsUsed : 0,
});

// ── Email helper ──────────────────────────────────────────────────────────────
const sendResetEmail = async (email, resetUrl) => {
  console.log("[sendResetEmail] Attempting to send reset email");

  try {
    await sendTransactionalEmail({
      to: email,
      subject: "Reset your VowLink password",
      html: `
        <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;background:#fdf8f0;border-radius:16px">
          <h2 style="color:#1A2E4A;font-size:22px;margin-bottom:8px">Reset your password</h2>
          <p style="color:#444;line-height:1.6">Click the button below to reset your VowLink password. This link expires in <strong>1 hour</strong>.</p>
          <a href="${resetUrl}" style="display:inline-block;background:#D8B76A;color:#1A2E4A;padding:14px 28px;border-radius:100px;text-decoration:none;font-weight:bold;letter-spacing:1px;margin:20px 0;font-size:14px">
            Reset Password
          </a>
          <p style="color:#999;font-size:13px">If you didn't request this, you can safely ignore this email.</p>
        </div>
      `,
    });

    console.log("[sendResetEmail] Email sent successfully");
  } catch (error) {
    console.error("[sendResetEmail] Failed to send email");
    throw error;
  }
};

// ── POST /api/auth/signup ─────────────────────────────────────────────────────
router.post("/signup", signupLimiter, async (req, res) => {
  try {
    const {
      partner1Name,
      partner2Name,
      couplePhone,
      email,
      password,
      weddingDate,
      weddingTime,
      rsvpDeadline,
      venue,
      receptionLocation,
      weddingColors,
      dressCode,
      plusOnePolicy,
      kidsAllowed,
    } = req.body;
    if (!partner1Name || !partner2Name || !email || !password)
      return res.status(400).json({ message: "All fields are required." });
    if (password.length < 6)
      return res
        .status(400)
        .json({ message: "Password must be at least 6 characters." });

    const existing = await User.findOne({ email });
    if (existing)
      return res
        .status(400)
        .json({ message: "An account with this email already exists." });

    const hashed = await bcrypt.hash(password, 12);
    // Compatibility wedding signup remains unchanged until the Phase 2 identity-only flow.
    const { provisionWeddingAccount } = require("../services/eventWorkspaces");
    const user = await provisionWeddingAccount({
      partner1Name,
      partner2Name,
      couplePhone: normalizeProfilePhone(couplePhone),
      email,
      password: hashed,
      weddingDate: weddingDate || null,
      weddingTime: weddingTime || "18:00",
      rsvpDeadline: rsvpDeadline || null,
      venue: venue || "",
      receptionLocation: receptionLocation || "",
      weddingColors: Array.isArray(weddingColors) ? weddingColors : [],
      dressCode: dressCode || "",
      plusOnePolicy:
        plusOnePolicy === "plus_one_allowed"
          ? "plus_one_allowed"
          : "invitation_only",
      kidsAllowed: typeof kidsAllowed === "boolean" ? kidsAllowed : true,
    });

    res.status(201).json({
      message: "Account created successfully",
      accessToken: generateAccessToken(user),
      refreshToken: generateRefreshToken(user._id),
      user: userPublic(user),
    });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.email) {
      return res.status(400).json({ message: "An account with this email already exists." });
    }
    res.status(500).json({ message: "Signup failed", error: "Unable to create account. Please try again." });
  }
});

// ── POST /api/auth/login ──────────────────────────────────────────────────────
router.post("/login", loginLimiter, async (req, res) => {
  try {
    const email = String(req.body?.email || "")
      .trim()
      .toLowerCase();
    const { password } = req.body;

    if (!email || !password)
      return res
        .status(400)
        .json({ message: "Email and password are required." });

    const user = await User.findOne({ email });

    if (!user)
      return res.status(404).json({ message: "Account does not exist." });

    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch)
      return res.status(401).json({ message: "Incorrect password." });
    // Suspended accounts cannot start a session (Milestone 5).
    if (user.accountStatus?.state === "suspended")
      return res.status(403).json({ message: "This account is suspended. Contact VowLink support.", code: "ACCOUNT_SUSPENDED" });

    res.status(200).json({
      message: "Login successful",
      accessToken: generateAccessToken(user),
      refreshToken: generateRefreshToken(user._id),
      user: userPublic(user),
    });
  } catch (error) {
    res.status(500).json({ message: "Login failed", error: error.message });
  }
});

// ── POST /api/auth/refresh ────────────────────────────────────────────────────
router.post("/refresh", async (req, res) => {
  const { refreshToken } = req.body;
  if (!refreshToken)
    return res.status(401).json({ message: "Refresh token required." });

  try {
    const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    const user = await User.findById(decoded.id);
    if (!user) return res.status(401).json({ message: "User not found." });
    // A suspension ends existing sessions at the next refresh (within an hour).
    if (user.accountStatus?.state === "suspended") return res.status(401).json({ message: "This account is suspended. Contact VowLink support.", code: "ACCOUNT_SUSPENDED" });
    res.status(200).json({ accessToken: generateAccessToken(user) });
  } catch {
    return res.status(401).json({
      message: "Invalid or expired refresh token. Please log in again.",
    });
  }
});

// ── GET /api/auth/me — fetch full profile (including media fields) ────────────
router.get("/me", protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("-password -checkInPinHash -resetPasswordToken -resetPasswordExpires");
    if (!user) return res.status(404).json({ message: "User not found" });
    res.status(200).json(user.accountMode === "events" ? require("../utils/accountSession").accountPublic(user)
      : { ...user.toJSON(), weddingLifecycle: require("../utils/weddingLifecycle").publicStatus(user) });
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch profile", error: error.message });
  }
});

// ── CHECK-IN PIN: status for couple dashboard ───────────────────────────────
router.get("/check-in-pin", protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("checkInPinHash checkInPinUpdatedAt");
    if (!user) return res.status(404).json({ message: "User not found" });

    res.status(200).json({
      enabled: Boolean(user.checkInPinHash),
      updatedAt: user.checkInPinUpdatedAt || null,
    });
  } catch (error) {
    res.status(500).json({ message: "Failed to load check-in PIN status", error: error.message });
  }
});

// ── CHECK-IN PIN: create/reset event access PIN ─────────────────────────────
// Shared VowLink library designs for the original wedding dashboard.
const inviteDesign = require("../services/legacyInviteDesign");
const designRoute = (work) => async (req, res) => {
  try { res.json(await work(req)); } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    console.error("Invitation design error:", error.message);
    res.status(500).json({ message: "The invitation design could not be saved. Please try again." });
  }
};
router.get("/invite-design", protect, designRoute((req) => inviteDesign.getDesign(req.user.id)));
router.put("/invite-design", protect, designRoute((req) => inviteDesign.saveDesign(req.user.id, req.body)));
router.put("/invite-design/photo", protect, designRoute((req) => inviteDesign.setPhoto(req.user.id, req.body)));
router.delete("/invite-design/photo", protect, designRoute((req) => inviteDesign.removePhoto(req.user.id)));

router.put("/check-in-pin", protect, async (req, res) => {
  try {
    const { pin } = req.body;
    const normalizedPin = String(pin || "").trim();

    if (!/^\d{4,8}$/.test(normalizedPin)) {
      return res.status(400).json({ message: "Check-in PIN must be 4 to 8 digits." });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    if (!["plus", "pro"].includes(user.tier || "unpaid")) {
      return res.status(403).json({ message: "Event check-in PINs are available on Plus and Pro plans." });
    }

    user.checkInPinHash = await bcrypt.hash(normalizedPin, 10);
    user.checkInPinUpdatedAt = new Date();
    await user.save();

    res.status(200).json({
      message: "Check-in PIN updated. Ushers can use it for event entry only.",
      enabled: true,
      updatedAt: user.checkInPinUpdatedAt,
    });
  } catch (error) {
    res.status(500).json({ message: "Failed to update check-in PIN", error: error.message });
  }
});

// ── CHECK-IN PIN: disable event access PIN ──────────────────────────────────
router.delete("/check-in-pin", protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    user.checkInPinHash = "";
    user.checkInPinUpdatedAt = undefined;
    await user.save();

    res.status(200).json({ message: "Check-in PIN disabled.", enabled: false, updatedAt: null });
  } catch (error) {
    res.status(500).json({ message: "Failed to disable check-in PIN", error: error.message });
  }
});

// ── PUT /api/auth/me — update profile ────────────────────────────────────────
router.put("/me", protect, async (req, res) => {
  try {
    const {
      partner1Name,
      partner2Name,
      couplePhone,
      weddingDate,
      weddingTime,
      rsvpDeadline,
      venue,
      venueName,
      receptionLocation,
      receptionName,
      weddingColors,
      dressCode,
      plusOnePolicy,
      kidsAllowed,
      cardTheme,
      defaultGuestTheme,
      customCardBg,
      pageBgTemplate,
      customTextColor,
      customTextColors,
      customFontFamily,
      customVerticalOffset,
      customTextSize,
      customTextSizeTitle,
      customTextSizeSubtitle,
      customTextSizeCoupleNames,
      customTextSizeGreeting,
      customTextSizeMessage,
      customTextSizeDetails,
      customTextSizeReception,
      customTextSizeColors,
      customTextBoldness,
      musicUrl,
      galleryPhotos,
      gallerySettings,
      galleryCaptions,
      guestPage,
      couplePhotoUrl,
      customShareMessage,
      coupleOverlayOpacity,
      customTextAlign,
      userHasCustomAlignment,
      userHasCustomTextColor,
      customHorizontalOffset,
      smartLayoutEnabled,
      registryEnabled,
      registryBankName,
      registryAccountName,
      registryAccountNumber,
      registryNotes,
      honeymoonFundTarget,
      honeymoonFundCurrent,
      timeline,
    } = req.body;

    const user = await User.findById(req.user.id, "+galleryUploads +mediaUploads");
    if (!user) return res.status(404).json({ message: "User not found" });
    if (Object.hasOwn(req.body, "weddingSite")) {
      let patch;
      try { patch = parseWeddingSitePatch(req.body.weddingSite); }
      catch (error) { return res.status(400).json({ message: error.message }); }
      for (const [key, value] of Object.entries(patch)) user.set(`weddingSite.faq.${key}`, value);
      // A dedicated FAQ save must not normalize unrelated legacy plan settings.
      if (Object.keys(req.body).length === 1) {
        await user.save();
        return res.status(200).json({
          message: "Profile updated",
          accessToken: generateAccessToken(user),
          user: userPublic(user),
        });
      }
    }
    const normalizedCustomCardBg = customCardBg !== undefined ? normalizePublicImageUrl(customCardBg) : undefined;
    const normalizedPageBgTemplate = pageBgTemplate !== undefined ? normalizePublicImageUrl(pageBgTemplate) : undefined;
    // Media addresses: only this couple's VowLink uploads, built-in assets, listed soundtracks,
    // Spotify links or the value already saved (utils/mediaPolicy.js).
    const mediaBefore = { musicUrl: user.musicUrl || "", couplePhotoUrl: user.couplePhotoUrl || "", customCardBg: user.customCardBg || "", pageBgTemplate: user.pageBgTemplate || "" };
    for (const [field, value] of [["musicUrl", musicUrl], ["couplePhotoUrl", couplePhotoUrl], ["customCardBg", normalizedCustomCardBg], ["pageBgTemplate", normalizedPageBgTemplate]]) {
      if (value === undefined) continue;
      // AI backgrounds the couple generated earlier are theirs too.
      const generated = (user.aiGeneratedImages || []).filter((item) => item?.imageUrl).map((item) => ({ url: item.imageUrl, kind: "image" }));
      const problem = mediaUrlProblem(field, value, { current: mediaBefore[field], uploads: [...(user.mediaUploads || []), ...(field === "musicUrl" || field === "couplePhotoUrl" ? [] : generated)] });
      if (problem) return res.status(400).json({ message: problem });
    }

    // Update timeline if provided
    if (timeline !== undefined) {
      // Validated and put in time order; an unchanged timeline is left exactly as saved.
      let parsed;
      try { parsed = require("../utils/weddingTimeline").parseWeddingTimeline(timeline, user.timeline?.map((item) => item.toObject?.() || item)); }
      catch (error) { return res.status(400).json({ message: error.message }); }
      if (parsed) user.timeline = parsed;
    }

    // Validate honeymoon fund target vs current
    const targetVal = honeymoonFundTarget !== undefined ? Number(honeymoonFundTarget) : user.honeymoonFundTarget;
    const currentVal = honeymoonFundCurrent !== undefined ? Number(honeymoonFundCurrent) : user.honeymoonFundCurrent;

    if (currentVal > targetVal && targetVal > 0) {
      return res.status(400).json({ message: "Current contribution cannot exceed the target goal." });
    }

    // Update basic settings safely (only if defined in request payload)
    if (partner1Name !== undefined) user.partner1Name = partner1Name;
    if (partner2Name !== undefined) user.partner2Name = partner2Name;
    if (couplePhone !== undefined) user.couplePhone = normalizeProfilePhone(couplePhone);
    
    if (weddingDate !== undefined) {
      const oldDateStr = user.weddingDate ? new Date(user.weddingDate).toDateString() : "";
      const newDateStr = weddingDate ? new Date(weddingDate).toDateString() : "";
      if (newDateStr !== oldDateStr) {
        user.weddingEmailSent = false;
      }
      user.weddingDate = weddingDate || null;
    }
    
    if (weddingTime !== undefined) user.weddingTime = weddingTime || "18:00";
    if (rsvpDeadline !== undefined) user.rsvpDeadline = rsvpDeadline || null;
    if (venue !== undefined) user.venue = venue || "";
    if (venueName !== undefined) user.venueName = venueName || "";
    if (receptionLocation !== undefined) user.receptionLocation = receptionLocation || "";
    if (receptionName !== undefined) user.receptionName = receptionName || "";
    if (weddingColors !== undefined) user.weddingColors = Array.isArray(weddingColors) ? weddingColors : [];
    if (dressCode !== undefined) user.dressCode = dressCode || "";
    if (plusOnePolicy !== undefined) {
      const nextPolicy = plusOnePolicy === "plus_one_allowed" ? "plus_one_allowed" : "invitation_only";
      // Plus-ones add a person to every party, so they count against the plan's guest limit.
      const plusOneMessage = require("../utils/legacyPlanLimits").checkPlusOneChange(user, await require("../models/Invitation").find({ userId: user._id }).select("allowedGuests").lean(), nextPolicy);
      if (plusOneMessage) return res.status(403).json({ message: plusOneMessage, code: "GUEST_LIMIT_REACHED" });
      user.plusOnePolicy = nextPolicy;
    }
    if (kidsAllowed !== undefined) user.kidsAllowed = typeof kidsAllowed === "boolean" ? kidsAllowed : true;
    if (defaultGuestTheme !== undefined && ["dark", "light", "system"].includes(defaultGuestTheme)) {
      user.defaultGuestTheme = defaultGuestTheme;
    }

    // Update registry settings
    if (typeof registryEnabled === "boolean") user.registryEnabled = registryEnabled;
    if (registryBankName !== undefined) user.registryBankName = registryBankName;
    if (registryAccountName !== undefined) user.registryAccountName = registryAccountName;
    if (registryAccountNumber !== undefined) user.registryAccountNumber = registryAccountNumber;
    if (registryNotes !== undefined) user.registryNotes = registryNotes;

    const previouslyReached = user.honeymoonFundTarget > 0 && user.honeymoonFundCurrent >= user.honeymoonFundTarget;

    if (typeof honeymoonFundTarget === "number") user.honeymoonFundTarget = honeymoonFundTarget;
    if (typeof honeymoonFundCurrent === "number") user.honeymoonFundCurrent = honeymoonFundCurrent;

    const newlyReached = user.honeymoonFundTarget > 0 && user.honeymoonFundCurrent >= user.honeymoonFundTarget;

    if (!previouslyReached && newlyReached) {
      sendHoneymoonGoalReachedNotification({
        coupleEmail: user.email,
        coupleName: `${user.partner1Name} & ${user.partner2Name}`,
        targetAmount: user.honeymoonFundTarget,
        currentAmount: user.honeymoonFundCurrent,
      });
    }

    // Apply tier limitations without deleting assets created while a higher plan was active.
    // Downgraded accounts keep published work; lower tiers just cannot replace locked fields.
    // Invitation designs, lettering, text colour and custom artwork are open on every plan,
    // and during free preparation (decided 19 December 2026). Plans differ by guest capacity,
    // event-management features and automation, not by design.
    if (cardTheme !== undefined) {
      if (!INVITATION_CARD_THEMES.includes(cardTheme)) return res.status(400).json({ message: "Choose one of the listed invitation designs." });
      user.cardTheme = cardTheme;
      if (cardTheme !== "custom") user.customCardBg = "";
    }
    if (normalizedCustomCardBg !== undefined && (cardTheme ?? user.cardTheme) === "custom") {
      if (typeof normalizedCustomCardBg !== "string" || normalizedCustomCardBg.length > 2048) return res.status(400).json({ message: "That design background could not be used." });
      user.customCardBg = normalizedCustomCardBg;
    }
    if (customFontFamily !== undefined) user.customFontFamily = customFontFamily;
    if (customTextColor !== undefined) user.customTextColor = customTextColor;

    if (user.tier === "unpaid") {
      user.registryEnabled = false;
    } else if (user.tier === "free") {
      if (normalizedPageBgTemplate !== undefined && normalizedPageBgTemplate !== user.pageBgTemplate) {
        return res.status(403).json({
          message: "Page backgrounds are locked on Classic. Existing backgrounds are preserved.",
        });
      }
      if (musicUrl !== undefined && musicUrl !== user.musicUrl) {
        return res.status(403).json({
          message: "Background music requires Plus or Pro. Existing music is preserved.",
        });
      }
      if (couplePhotoUrl !== undefined && couplePhotoUrl !== user.couplePhotoUrl) {
        return res.status(403).json({
          message: "Couple photo changes require Plus or Pro. Existing photo is preserved.",
        });
      }
    } else if (user.tier === "plus") {
      if (normalizedPageBgTemplate !== undefined) {
        if (
          normalizedPageBgTemplate === "" ||
          PLUS_CARD_BACKGROUNDS.includes(normalizedPageBgTemplate) ||
          normalizedPageBgTemplate.startsWith("/Free Plan Vowlink/") ||
          normalizedPageBgTemplate.startsWith("/Plus Plans Vowlink/")
        ) {
          user.pageBgTemplate = normalizedPageBgTemplate;
        } else if (normalizedPageBgTemplate !== user.pageBgTemplate) {
          return res.status(403).json({
            message: "This page background requires Pro. Existing background is preserved.",
          });
        }
      }
      if (musicUrl !== undefined) user.musicUrl = musicUrl;
      if (couplePhotoUrl !== undefined) user.couplePhotoUrl = couplePhotoUrl;
      if (typeof coupleOverlayOpacity === "number") user.coupleOverlayOpacity = coupleOverlayOpacity;
    } else if (user.tier === "pro") {
      if (musicUrl !== undefined) user.musicUrl = musicUrl;
      if (couplePhotoUrl !== undefined) user.couplePhotoUrl = couplePhotoUrl;
      if (typeof coupleOverlayOpacity === "number") user.coupleOverlayOpacity = coupleOverlayOpacity;
      if (normalizedPageBgTemplate !== undefined) user.pageBgTemplate = normalizedPageBgTemplate;
    }

    // Gallery photos: every paid plan, within its allowance, only from this couple's uploads.
    const galleryPhotosMessage = applyGalleryPhotos(user, galleryPhotos);
    if (galleryPhotosMessage) return res.status(galleryPhotosMessage.status).json({ message: galleryPhotosMessage.message });

    // Slideshow of Memories settings and captions follow the gallery's own plan rule.
    if (gallerySettings !== undefined || galleryCaptions !== undefined) {
      const galleryMessage = applyGalleryDetails(user, { gallerySettings, galleryCaptions });
      if (galleryMessage) return res.status(galleryMessage.status).json({ message: galleryMessage.message });
    }

    if (guestPage !== undefined) {
      const guestPageMessage = applyGuestPage(user, guestPage);
      if (guestPageMessage) return res.status(guestPageMessage.status).json({ message: guestPageMessage.message });
    }

    // Apply fine-tuning inputs for all tiers
    if (typeof customVerticalOffset === "number") user.customVerticalOffset = customVerticalOffset;
    if (typeof customHorizontalOffset === "number") user.customHorizontalOffset = customHorizontalOffset;
    if (typeof customTextSize === "number") user.customTextSize = customTextSize;
    if (typeof customTextSizeTitle === "number") user.customTextSizeTitle = customTextSizeTitle;
    if (typeof customTextSizeSubtitle === "number") user.customTextSizeSubtitle = customTextSizeSubtitle;
    if (typeof customTextSizeCoupleNames === "number") user.customTextSizeCoupleNames = customTextSizeCoupleNames;
    if (typeof customTextSizeGreeting === "number") user.customTextSizeGreeting = customTextSizeGreeting;
    if (typeof customTextSizeMessage === "number") user.customTextSizeMessage = customTextSizeMessage;
    if (typeof customTextSizeDetails === "number") user.customTextSizeDetails = customTextSizeDetails;
    if (typeof customTextSizeReception === "number") user.customTextSizeReception = customTextSizeReception;
    if (typeof customTextSizeColors === "number") user.customTextSizeColors = customTextSizeColors;
    if (customTextColors !== undefined && typeof customTextColors === "object") {
      user.customTextColors = normalizeCustomTextColors(customTextColors);
    }
    if (customTextBoldness !== undefined && ["normal", "medium", "bold"].includes(customTextBoldness)) {
      user.customTextBoldness = customTextBoldness;
    }

    if (customTextAlign && ["left", "center", "right"].includes(customTextAlign)) {
      user.customTextAlign = customTextAlign;
    }

    if (typeof userHasCustomAlignment === "boolean") {
      user.userHasCustomAlignment = userHasCustomAlignment;
    }

    if (typeof userHasCustomTextColor === "boolean") {
      user.userHasCustomTextColor = userHasCustomTextColor;
    }

    if (typeof smartLayoutEnabled === "boolean") {
      user.smartLayoutEnabled = smartLayoutEnabled;
    }

    if (customShareMessage !== undefined) {
      user.customShareMessage = customShareMessage;
    }

    // A replaced or removed upload of this couple's is deleted from storage once nothing uses it.
    const inUse = new Set([user.musicUrl, user.couplePhotoUrl, user.customCardBg, user.pageBgTemplate].filter(Boolean));
    const released = (user.mediaUploads || []).filter((item) => Object.values(mediaBefore).includes(item.url) && !inUse.has(item.url));
    if (released.length) user.mediaUploads = user.mediaUploads.filter((item) => !released.includes(item));
    await user.save();
    for (const item of released) await mediaStorage().destroy(item.storageId, { kind: item.kind }).catch((error) => console.warn("Media cleanup warning:", error.message));

    res.status(200).json({
      message: "Profile updated",
      accessToken: generateAccessToken(user),
      user: userPublic(user),
    });
  } catch (error) {
    res.status(500).json({ message: "Update failed", error: error.message });
  }
});

// ── POST /api/auth/upgrade — mock tier upgrade ─────────────────────────────────
router.post("/upgrade", protect, async (req, res) => {
  // Free plan changes are a local-development shortcut only; see utils/runtimeSafety.js.
  if (!devPaymentBypassAllowed(mongoose.connection.host)) {
    return res.status(403).json({ message: "Bypass upgrades are disabled in this environment." });
  }
  try {
    const { tier } = req.body;
    if (!["unpaid", "free", "plus", "pro"].includes(tier)) {
      return res.status(400).json({ message: "Invalid subscription tier." });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    user.tier = tier;
    await user.save();

    res.status(200).json({
      message: `Successfully activated ${tier === "free" ? "CLASSIC" : tier.toUpperCase()} tier! `,
      accessToken: generateAccessToken(user),
      user: userPublic(user),
    });
  } catch (error) {
    res.status(500).json({ message: "Upgrade failed", error: error.message });
  }
});

// ── POST /api/auth/make-admin-dev — retired in Milestone 5 ─────────────────────
// Admin roles are no longer granted through any HTTP request, in any environment.
// Use scripts/grant-admin-role.cjs from a machine with database access.
router.post("/make-admin-dev", (req, res) => res.status(410).json({ message: "Admin roles cannot be granted through the API. Use the grant-admin-role script.", code: "ADMIN_GRANT_RETIRED" }));


// ── POST /api/auth/forgot-password ───────────────────────────────────────────
// Only a fingerprint of a reset code is stored, so the database never holds a usable link.
const resetFingerprint = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");

router.post("/forgot-password", forgotPasswordLimiter, async (req, res) => {
  try {
    const email = String(req.body?.email || "")
      .trim()
      .toLowerCase();
    console.log("[forgot-password] Reset request received");

    if (!email) return res.status(400).json({ message: "Email is required." });

    const user = await User.findOne({ email });
    console.log("[forgot-password] User found:", !!user);

    if (!user) {
      console.log("[forgot-password] No matching account; reset email not sent");
      return res
        .status(200)
        .json({ message: "If that email exists, a reset link has been sent." });
    }

    const token = crypto.randomBytes(32).toString("hex");
    user.resetPasswordToken = resetFingerprint(token);
    user.resetPasswordExpires = new Date(Date.now() + 60 * 60 * 1000);
    await user.save();
    console.log("[forgot-password] Reset token saved to database");

    const clientUrl = (process.env.PUBLIC_SITE_URL || process.env.CLIENT_URL || process.env.FRONTEND_URL || "https://vowlink.co").replace(/\/+$/, "");
    const resetUrl = `${clientUrl}/admin/reset-password/${token}`;

    if (!isEmailConfigured()) {
      console.warn("[forgot-password] Transactional email not configured; reset email not sent");
    } else {
      try {
        console.log("[forgot-password] Calling sendResetEmail()...");
        await sendResetEmail(email, resetUrl);
        console.log("[forgot-password] Email sent successfully");
      } catch {
        console.error("[forgot-password] Failed to send reset email");
      }
    }

    res
      .status(200)
      .json({ message: "If that email exists, a reset link has been sent." });
  } catch (error) {
    console.error("[forgot-password] Unexpected password-reset processing failure");
    res
      .status(500)
      .json({ message: "Failed to process request.", error: error.message });
  }
});

// ── POST /api/auth/reset-password/:token ─────────────────────────────────────
router.post("/reset-password/:token", resetPasswordLimiter, async (req, res) => {
  try {
    const { password } = req.body;
    if (!password || password.length < 6)
      return res
        .status(400)
        .json({ message: "Password must be at least 6 characters." });

    const user = await User.findOne({
      resetPasswordToken: resetFingerprint(req.params.token),
      resetPasswordExpires: { $gt: new Date() },
    });

    if (!user)
      return res
        .status(400)
        .json({ message: "Reset link is invalid or has expired." });

    user.password = await bcrypt.hash(password, 12);
    user.resetPasswordToken = null;
    user.resetPasswordExpires = null;
    await user.save();

    res
      .status(200)
      .json({ message: "Password reset successfully. You can now log in." });
  } catch (error) {
    res.status(500).json({ message: "Reset failed.", error: error.message });
  }
});

// ── PUT /api/auth/change-password ─────────────────────────────────────────────
router.put("/change-password", protect, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: "Current and new password are required." });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters." });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Incorrect current password." });
    }

    user.password = await bcrypt.hash(newPassword, 12);
    await user.save();

    res.status(200).json({ message: "Password changed successfully!" });
  } catch (error) {
    res.status(500).json({ message: "Failed to change password", error: error.message });
  }
});

// ── DELETE /api/auth/delete-account ───────────────────────────────────────────
router.delete("/delete-account", protect, async (req, res) => {
  try {
    const { confirmPassword } = req.body;
    if (!confirmPassword) {
      return res.status(400).json({ message: "Please enter your password to confirm account deletion." });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    const isMatch = await bcrypt.compare(confirmPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Incorrect password. Account deletion canceled." });
    }

    // Guest lists, replies and photos are erased for good; payment records are kept.
    await eraseAccount(user._id);

    res.status(200).json({ message: "Your VowLink account has been successfully deleted." });
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : "Failed to delete account" });
  }
});

// Public, read-only release verification. No credentials or customer data.
router.get("/pricing", (_req, res) => {
  res.set("Cache-Control", "no-store").json({ version: PRICING_VERSION, currency: "NGN", prices: PLAN_PRICES_NGN,
    amounts: Object.fromEntries(Object.entries(PLAN_PRICES_NGN).map(([tier, amount]) => [tier, amount * 100])),
    checkoutConfigured: /^sk_(test|live)_/.test(process.env.PAYSTACK_SECRET_KEY?.trim() || ""),
    legacyCutoverAt: PRICING_CUTOVER_AT, release: process.env.RENDER_GIT_COMMIT || null });
});
// What this account would pay for each plan: full price for a first plan, the
// difference for an upgrade, nothing for a plan it already holds.
router.get("/upgrade/quote", protect, async (req, res) => {
  const user = await User.findById(req.user.id).select("tier").lean();
  if (!user) return res.status(404).json({ message: "User not found." });
  res.set("Cache-Control", "no-store").json({ version: PRICING_VERSION, currency: "NGN", currentTier: user.tier || "unpaid",
    quotes: Object.fromEntries(Object.keys(PLAN_PRICES_NGN).map((tier) => [tier, legacyPlanQuote(user.tier || "unpaid", tier)])) });
});
router.post("/upgrade/initialize", protect, async (req, res) => {
  try {
    const owner = await User.findById(req.user.id).select("weddingLifecycle");
    if (require("../utils/weddingLifecycle").isCancelled(owner)) return res.status(409).json({ code: "WEDDING_CANCELLED", message: "Plan purchases are switched off because this wedding is cancelled. Restore the wedding in Settings first." });
    const { tier, currency = "NGN" } = req.body || {};
    if (!Object.hasOwn(PLAN_PRICES_NGN, tier) || currency !== "NGN" ||
        Object.keys(req.body || {}).some(key => !["tier", "currency"].includes(key))) {
      return res.status(400).json({ message: "Choose a valid plan. Checkout amounts are determined by the server in NGN." });
    }
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found." });
    const quote = legacyPlanQuote(user.tier || "unpaid", tier);
    if (!quote) return res.status(409).json({ message: "Your current plan already includes this plan." });
    const secret = getPaystackSecretKey();
    const amount = quote.amountNgn * 100;
    const reference = `vowlink-plan-${crypto.randomUUID()}`;
    const upgrade = quote.kind === "upgrade" ? { kind: "upgrade", fromTier: quote.fromTier } : {};
    const metadata = { paymentType: "couple_upgrade", tier, userId: String(user._id), pricingVersion: quote.pricingVersion, ...upgrade,
      priceSignature: quoteSignature(secret, { tier, userId: user._id, email: user.email, reference, amount, pricingVersion: quote.pricingVersion, fromTier: upgrade.fromTier }) };
    const site = (process.env.PUBLIC_SITE_URL || process.env.CLIENT_URL || process.env.FRONTEND_URL || "https://vowlink.co").replace(/\/+$/, "");
    const initialized = await axios.post("https://api.paystack.co/transaction/initialize", {
      email: user.email, amount, currency: "NGN", reference, metadata,
      callback_url: `${site}/admin/billing?paymentTier=${tier}`,
    }, { headers: { Authorization: `Bearer ${secret}` }, timeout: 15000 });
    const data = initialized.data?.data;
    if (initialized.data?.status !== true || data?.reference !== reference || !data.access_code ||
        !/^https:\/\/checkout\.paystack\.com\/[a-zA-Z0-9_-]+$/.test(data.authorization_url || "")) {
      return res.status(502).json({ message: "Could not initialize checkout. Please retry." });
    }
    res.set("Cache-Control", "no-store").json({ reference, amount, currency: "NGN", accessCode: data.access_code,
      authorizationUrl: data.authorization_url, version: quote.pricingVersion, kind: quote.kind, fromTier: quote.fromTier });
  } catch (error) {
    res.status(error.statusCode || 502).json({ message: "Payments are temporarily unavailable. No plan has been changed." });
  }
});

// ── POST /api/auth/upgrade/verify — actual Paystack verification ──────────────
router.post("/upgrade/verify", protect, async (req, res) => {
  try {
    const { reference, tier } = req.body;
    if (!reference || !tier) {
      return res.status(400).json({ message: "Reference and tier are required." });
    }

    if (!["free", "plus", "pro"].includes(tier)) {
      return res.status(400).json({ message: "Invalid tier." });
    }

    // Dev bypass for local testing
    if (reference && reference.startsWith("MOCK-")) {
      if (!devPaymentBypassAllowed(mongoose.connection.host)) {
        return res.status(403).json({ message: "Test payments are disabled in this environment." });
      }
      const user = await User.findById(req.user.id);
      if (!user) return res.status(404).json({ message: "User not found." });
      user.tier = tier;
      await user.save();
      return res.status(200).json({
        message: `[DEV BYPASS] Successfully verified and activated ${tier === "free" ? "CLASSIC" : tier.toUpperCase()} tier! `,
        accessToken: generateAccessToken(user),
        user: userPublic(user),
      });
    }

    const secretKey = getPaystackSecretKey();
    const response = await axios.get(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {

      headers: {
        Authorization: `Bearer ${secretKey}`,
      },
    });

    if (response.data.status !== true || response.data.data.status !== "success") {
      return res.status(400).json({ message: "Payment verification failed on Paystack." });
    }

    const paystackData = response.data.data;
    if (!matchesPaystackMode(secretKey, paystackData)) {
      return res.status(400).json({ message: "Payment mode mismatch." });
    }
    if (
      paystackData.metadata?.paymentType !== "couple_upgrade" ||
      paystackData.metadata?.tier !== tier ||
      String(paystackData.metadata?.userId) !== String(req.user.id) ||
      paystackData.customer?.email?.toLowerCase() !== req.user.email.toLowerCase()
    ) {
      return res.status(400).json({ message: "Payment details do not match this account or plan." });
    }
    if (paystackData.reference !== reference || !planPaymentMatches(paystackData, { tier, userId: req.user.id, email: req.user.email, secret: secretKey })) {
      return res.status(400).json({ message: `Payment amount mismatch. Expected amount for ${tier.toUpperCase()}.` });
    }

    const current = await User.findById(req.user.id);
    if (!current) return res.status(404).json({ message: "User not found." });
    const applied = await applyLegacyPlanPayment({ user: current, transaction: paystackData, tier, via: "verify" });
    const user = applied.user || current;
    const name = user.tier === "free" ? "CLASSIC" : String(user.tier).toUpperCase();
    res.status(200).json({
      message: applied.outcome === "needs_review"
        ? `Payment received. Your plan is ${name}; our team will review this payment because ${applied.reason === "already_held" ? "your account already had this plan" : "your plan changed while you were paying"}. Nothing else is charged.`
        : `Successfully verified and upgraded to ${name} tier! `,
      outcome: applied.outcome,
      accessToken: generateAccessToken(user),
      user: userPublic(user),
    });
  } catch (error) {
    console.error("Paystack verification error:", error.response?.data || error.message);
    if (error.statusCode === 409) return res.status(409).json({ message: error.message });
    res.status(500).json({ message: "Verification failed", error: error.message });
  }
});

// ── POST /api/auth/registry/verify — verify guest contribution ────────────────
// Public: guests call this. Return the gift only.
router.post("/registry/verify", async (req, res) => {
  try {
    const { reference, coupleId, guestName, amount, message } = req.body;
    if (!reference || !coupleId || !guestName || !amount) {
      return res.status(400).json({ message: "Reference, coupleId, guestName, and amount are required." });
    }



    const secretKey = getPaystackSecretKey();
    const response = await axios.get(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: {
        Authorization: `Bearer ${secretKey}`,
      },
    });

    if (response.data.status !== true || response.data.data.status !== "success") {
      return res.status(400).json({ message: "Payment verification failed on Paystack." });
    }

    const paystackData = response.data.data;
    if (!matchesPaystackMode(secretKey, paystackData)) {
      return res.status(400).json({ message: "Payment mode mismatch." });
    }
    if (
      paystackData.metadata?.paymentType !== "registry_gift" ||
      String(paystackData.metadata?.coupleId) !== String(coupleId)
    ) {
      return res.status(400).json({ message: "Payment details do not match this gift." });
    }
    // The gift is the price portion only; a Paystack-reported customer-paid fee is not credited.
    const charge = splitCharge(paystackData);
    const paystackAmount = charge.status === "invalid" ? -1 : charge.baseKobo; // in kobo
    const paystackCurrency = paystackData.currency;

    // verify that amount matches paystackAmount (with some tolerance)
    const expectedKobo = Number(amount) * 100;
    if (paystackAmount <= 0 || (paystackCurrency === "NGN" && Math.abs(paystackAmount - expectedKobo) > 100)) {
      return res.status(400).json({ message: "Payment amount mismatch." });
    }

    const couple = await User.findById(coupleId);
    if (!couple) return res.status(404).json({ message: "Couple not found." });

    const Gift = require("../models/Gift");
    
    // Check if reference already verified
    const existing = await Gift.findOne({ paymentReference: reference });
    if (existing) {
      return res.status(200).json({
        message: "Contribution already verified and recorded.",
        gift: existing,
      });
    }

    const gift = await Gift.create({
      userId: coupleId,
      guestName,
      amount: Number(amount),
      message: message || "",
      paymentReference: reference,
      status: "success",
    });

    const previouslyReached = couple.honeymoonFundTarget > 0 && couple.honeymoonFundCurrent >= couple.honeymoonFundTarget;
    couple.honeymoonFundCurrent = (couple.honeymoonFundCurrent || 0) + Number(amount);
    await couple.save();

    const newlyReached = couple.honeymoonFundTarget > 0 && couple.honeymoonFundCurrent >= couple.honeymoonFundTarget;
    if (!previouslyReached && newlyReached) {
      sendHoneymoonGoalReachedNotification({
        coupleEmail: couple.email,
        coupleName: `${couple.partner1Name} & ${couple.partner2Name}`,
        targetAmount: couple.honeymoonFundTarget,
        currentAmount: couple.honeymoonFundCurrent,
      }).catch((err) => console.error("Honeymoon email notification error:", err.message));
    }

    res.status(200).json({
      message: "Contribution successfully verified and recorded! ",
      gift,
    });
  } catch (error) {
    console.error("Registry verify error:", error.response?.data || error.message);
    res.status(500).json({ message: "Verification failed", error: error.message });
  }
});

// ── GET /api/auth/registry/gifts — list all contributions for couple ──────────
router.get("/registry/gifts", protect, async (req, res) => {
  try {
    const Gift = require("../models/Gift");
    const gifts = await Gift.find({ userId: req.user.id }).sort({ createdAt: -1 });
    res.status(200).json(gifts);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch gifts", error: error.message });
  }
});

// ── POST /api/auth/paystack/webhook — Paystack Webhook Listener ──────────────
router.post("/paystack/webhook", async (req, res) => {
  try {
    const secretKey = getPaystackSecretKey();
    if (!hasValidPaystackSignature(req.body, req.headers["x-paystack-signature"], secretKey)) {
      return res.status(401).json({ message: "Invalid signature" });
    }

    const event = req.body;
    // Online cash gifts (December 2026): refunds a person issued in the Paystack dashboard.
    if (event.event === "refund.processed") {
      await require("../services/giftPayments").applyRefund(event.data);
      return res.status(200).send("Webhook received");
    }
    if (event.event === "charge.success") {
      // Online cash gifts: confirmed through Paystack's verify API (amount, mode, split),
      // never from this body alone, so they are handled before anything reads it.
      if (event.data?.metadata?.paymentType === "cash_gift") {
        await require("../services/giftPayments").applyWebhook(event.data);
        return res.status(200).send("Webhook received");
      }
      // Paystack can leave the fee split out of a webhook. With a customer-paid fee the total
      // would then look like the wrong price, so ask Paystack for the full transaction.
      // Event plans, event send packs and vendor listings do this in their own handlers.
      // A wedding plan paid at exactly its price needs no lookup, so it is checked first below.
      const confirmFeeSplit = async () => {
        if (splitCharge(event.data).status !== "incomplete") return;
        const full = await require("../services/paystackClient").paystack().verify(event.data.reference).catch(() => null);
        if (full?.status === "success" && full.reference === event.data.reference) event.data = full;
      };
      if (event.data?.metadata?.paymentType === "registry_gift" || (event.data?.metadata?.paymentType === "whatsapp_send_pack" && !event.data.metadata.checkoutId)) await confirmFeeSplit();
      const { reference, customer, metadata } = event.data;
      const email = customer.email;
      if (!matchesPaystackMode(secretKey, event.data)) {
        return res.status(400).json({ message: "Payment mode mismatch." });
      }
      
      // Event-specific activations (Phase 4C) have their own idempotent handler and
      // never touch account tiers, credits or gifts.
      if (metadata?.paymentType === "event_activation") {
        await require("../services/eventPayments").applyWebhook(event.data);
        return res.status(200).send("Webhook received");
      }
      // WhatsApp send packs bought inside an event workspace carry their own
      // signed checkout record; legacy wedding packs continue below unchanged.
      if (metadata?.paymentType === "whatsapp_send_pack" && metadata?.checkoutId) {
        await require("../services/eventWhatsApp").applyPackWebhook(event.data);
        return res.status(200).send("Webhook received");
      }
      // Vendor listing periods (Milestone 4): one payment, one 30-day period, never auto-renewed.
      if (metadata?.paymentType === "vendor_listing") {
        await require("../services/vendorListing").applyWebhook(event.data);
        return res.status(200).send("Webhook received");
      }
      const paymentType = metadata?.paymentType || "couple_upgrade";
      const targetTier = metadata?.tier;
      
      if (paymentType === "couple_upgrade" && targetTier && ["free", "plus", "pro"].includes(targetTier)) {
        const user = metadata?.userId
          ? await User.findById(metadata.userId)
          : await User.findOne({ email: email.toLowerCase() });
        const planMatches = () => user && planPaymentMatches(event.data, { tier: targetTier, userId: user._id, email: user.email, secret: secretKey });
        let paymentMatches = planMatches();
        if (user && !paymentMatches && splitCharge(event.data).status === "incomplete") {
          await confirmFeeSplit();
          paymentMatches = matchesPaystackMode(secretKey, event.data) && planMatches();
        }
        if (paymentMatches) {
          const applied = await applyLegacyPlanPayment({ user, transaction: event.data, tier: targetTier, via: "webhook" });
          console.log(`[PAYSTACK WEBHOOK] Original wedding plan payment ${reference}: ${applied.outcome}`);
        } else {
          console.warn(`[PAYSTACK WEBHOOK] Paid wedding plan payment ${reference} was not applied: details do not match. Needs manual review.`);
        }
      } else if (paymentType === "whatsapp_send_pack") {
        const pack = getWhatsAppSendPack(metadata?.packId);
        const userId = metadata?.userId;
        const user = userId
          ? await User.findById(userId)
          : await User.findOne({ email: email.toLowerCase() });

        if (pack && user && (user.tier || "unpaid") === "pro") {
          const expectedAmount = pack.priceInNgn * 100;
          // Tolerance applies to the price portion; a Paystack-reported customer-paid fee is excluded.
          const charge = splitCharge(event.data);
          const paidBase = charge.status === "invalid" ? -1 : charge.baseKobo;
          if (event.data.currency === "NGN" && paidBase >= expectedAmount * 0.95 && paidBase <= expectedAmount * 1.05) {
            const { alreadyApplied } = await applyWhatsAppSendPackPurchase({
              userId: user._id,
              reference,
              pack,
            });
            if (alreadyApplied) {
              console.log(`[PAYSTACK WEBHOOK] WhatsApp send pack ${reference} was already applied`);
            } else {
              console.log(`[PAYSTACK WEBHOOK] Added ${pack.sends} WhatsApp sends to ${user.email}`);
            }
          }
        }
      } else if (paymentType === "registry_gift") {
        const Gift = require("../models/Gift");
        const existing = await Gift.findOne({ paymentReference: reference });
        const charge = splitCharge(event.data);
        if (!existing && charge.status !== "invalid") {
          const coupleId = metadata?.coupleId;
          const guestName = metadata?.guestName || "Anonymous Guest";
          // Credit the gift itself, not a Paystack fee the guest paid on top.
          const amount = charge.baseKobo / 100; // kobo to NGN
          const message = metadata?.message || "";
          
          if (coupleId) {
            const couple = await User.findById(coupleId);
            if (couple) {
              await Gift.create({
                userId: coupleId,
                guestName,
                amount,
                message,
                paymentReference: reference,
                status: "success",
              });
              
              const previouslyReached = couple.honeymoonFundTarget > 0 && couple.honeymoonFundCurrent >= couple.honeymoonFundTarget;
              couple.honeymoonFundCurrent = (couple.honeymoonFundCurrent || 0) + amount;
              await couple.save();
              
              const newlyReached = couple.honeymoonFundTarget > 0 && couple.honeymoonFundCurrent >= couple.honeymoonFundTarget;
              if (!previouslyReached && newlyReached) {
                const { sendHoneymoonGoalReachedNotification } = require("../utils/email");
                sendHoneymoonGoalReachedNotification({
                  coupleEmail: couple.email,
                  coupleName: `${couple.partner1Name} & ${couple.partner2Name}`,
                  targetAmount: couple.honeymoonFundTarget,
                  currentAmount: couple.honeymoonFundCurrent,
                }).catch((err) => console.error("Honeymoon target notification error:", err.message));
              }
              console.log(`[PAYSTACK WEBHOOK] Recorded gift of ₦${amount} to couple ${couple.email}`);
            }
          }
        }
      }
    }

    res.status(200).send("Webhook received");
  } catch (error) {
    console.error("Paystack webhook error:", error.message);
    res.status(error.statusCode || 500).json({ message: "Webhook handler failed" });
  }
});

// ── DELETE /api/auth/gallery-photo (Delete a gallery photo from Cloudinary + DB) ──
router.delete("/gallery-photo", protect, async (req, res) => {
  try {
    const { photoUrl } = req.body;
    if (!photoUrl || typeof photoUrl !== "string") {
      return res.status(400).json({ message: "No photoUrl provided." });
    }
    // Only a photo in this couple's own gallery can be deleted. Without this check any
    // signed-in account could remove any stored file by naming its address.
    const owner = await User.findById(req.user.id).select("galleryPhotos +galleryUploads");
    if (!owner || !(owner.galleryPhotos || []).includes(photoUrl)) {
      return res.status(404).json({ message: "That photo is not in your gallery." });
    }
    // Photos from the optimized gallery route are removed through media storage by their id.
    const upload = (owner.galleryUploads || []).find((item) => item.url === photoUrl);
    if (upload) {
      await mediaStorage().destroy(upload.storageId).catch((error) => console.warn("Gallery photo cleanup warning:", error.message));
      await User.updateOne({ _id: req.user.id }, { $pull: { galleryPhotos: photoUrl, galleryCaptions: { url: photoUrl }, galleryUploads: { url: photoUrl } } });
      return res.status(200).json({ message: "Photo deleted successfully." });
    }

    // Extract the public_id from the Cloudinary URL
    // e.g. https://res.cloudinary.com/<cloud>/image/upload/v123/vowlink/couples/abc123.jpg
    // public_id = "vowlink/couples/abc123"
    const urlParts = photoUrl.split("/");
    const uploadIndex = urlParts.indexOf("upload");
    if (uploadIndex !== -1 && uploadIndex + 2 < urlParts.length) {
      // Skip the version segment (v12345) if present
      let afterUpload = urlParts.slice(uploadIndex + 1);
      if (afterUpload[0] && /^v\d+$/.test(afterUpload[0])) {
        afterUpload = afterUpload.slice(1);
      }
      const publicIdWithExt = afterUpload.join("/");
      const publicId = publicIdWithExt.replace(/\.[^/.]+$/, ""); // strip extension
      try {
        await cloudinary.uploader.destroy(publicId);
      } catch (cloudErr) {
        console.warn("Cloudinary destroy warning:", cloudErr.message);
        // Non-fatal — still remove from DB even if Cloudinary delete fails
      }
    }

    // Remove the URL from the user's galleryPhotos array in the DB
    await User.updateOne({ _id: req.user.id }, { $pull: { galleryPhotos: photoUrl, galleryCaptions: { url: photoUrl } } });

    res.status(200).json({ message: "Photo deleted successfully." });
  } catch (error) {
    console.error("Gallery photo delete error:", error);
    res.status(500).json({ message: "Failed to delete photo.", error: error.message });
  }
});

// Gallery photos: checked by decoding, optimized to WebP without metadata, and recorded as
// this couple's upload so it can join their gallery (imageOptimizer.js).
router.post("/gallery-photo", protect, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== "object" || Object.keys(req.body).some((key) => key !== "image")) return res.status(400).json({ message: "Unexpected request fields." });
    const user = await User.findById(req.user.id).select("tier galleryPhotos");
    if (!user) return res.status(404).json({ message: "User not found" });
    if (normalizeGalleryLimit(user.tier) === 0) return res.status(403).json({ message: "Choose a plan to add gallery photos." });
    if ((user.galleryPhotos || []).length >= galleryAllowance(user)) return res.status(409).json({ message: `Your plan includes ${galleryAllowance(user)} gallery photos. Remove one first.` });
    const image = await prepareGalleryPhoto(req.body.image);
    const stored = await mediaStorage().upload(image.dataUri, { folder: `vowlink/couples/${user._id}/gallery` });
    // Keep the most recent uploads only; older unsaved ones are no longer addable.
    await User.updateOne({ _id: user._id }, { $push: { galleryUploads: { $each: [{ url: stored.url, storageId: stored.storageId, createdAt: new Date() }], $slice: -80 } } });
    return res.status(201).json({ url: stored.url, width: image.width, height: image.height, before: image.before, after: image.after, optimized: image.optimized });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    console.error("Gallery photo upload error:", error.message);
    return res.status(500).json({ message: "The photo could not be uploaded. Please try again." });
  }
});

// Postpone or cancel the wedding, or bring it back (December 2026). The couple's own
// session only. Guests see a notice; cancelling stops new RSVPs, payments and automated
// sends. Nothing is deleted and no retention job applies.
router.put("/wedding-status", protect, async (req, res) => {
  try {
    if (req.user?.type) return res.status(403).json({ message: "Sign in as the couple to change the wedding status." });
    const lifecycle = require("../utils/weddingLifecycle");
    const user = await User.findById(req.user.id);
    if (!user || user.accountMode === "events") return res.status(404).json({ message: "User not found" });
    const { set, unset } = lifecycle.statusChange(user, req.body);
    const updated = await User.findOneAndUpdate({ _id: user._id, "weddingLifecycle.statusChangedAt": user.weddingLifecycle?.statusChangedAt ?? null },
      { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { returnDocument: "after", runValidators: true });
    if (!updated) return res.status(409).json({ message: "The wedding status changed in another tab. Reload and try again." });
    return res.json({ weddingLifecycle: lifecycle.publicStatus(updated), user: userPublic(updated) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message, code: error.code });
    return res.status(500).json({ message: "Could not change the wedding status." });
  }
});

// Couple photo, card background and music uploads (Settings). The real file contents are
// checked; images are optimized (photo or artwork profile) without metadata; audio must be
// MP3, M4A, OGG or WAV. Only data URIs are accepted, so nothing is ever fetched from a web
// address. Each upload is recorded as this couple's, which is what lets it be saved and,
// later, safely deleted. "/upload" is kept for pages opened before this change.
const MEDIA_PURPOSES = { couplePhoto: { kind: "image", profile: "photo", paid: true }, cardBackground: { kind: "image", profile: "artwork", paid: false }, music: { kind: "audio", paid: true } };
async function handleMediaUpload(req, res) {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    if (Object.keys(body).some((key) => !["file", "purpose"].includes(key))) return res.status(400).json({ message: "Unexpected request fields." });
    const file = body.file;
    if (typeof file !== "string" || !file.startsWith("data:")) return res.status(400).json({ message: "Choose a file from your device to upload." });
    const purposeName = body.purpose || (file.startsWith("data:audio/") ? "music" : "cardBackground");
    const purpose = MEDIA_PURPOSES[purposeName];
    if (!purpose) return res.status(400).json({ message: "Unknown upload type." });
    const user = await User.findById(req.user.id).select("tier");
    if (!user) return res.status(404).json({ message: "User not found" });
    if (purpose.paid && !["plus", "pro"].includes(user.tier)) return res.status(403).json({ message: purposeName === "music" ? "Background music requires Plus or Pro." : "The couple photo requires Plus or Pro." });
    const prepared = purpose.kind === "audio" ? prepareAudio(file) : await prepareImage(file, purpose.profile);
    const stored = await mediaStorage().upload(prepared.dataUri, { folder: `vowlink/couples/${user._id}/${purposeName === "music" ? "music" : "images"}`, kind: purpose.kind });
    await User.updateOne({ _id: user._id }, { $push: { mediaUploads: { $each: [{ url: stored.url, storageId: stored.storageId, kind: purpose.kind, purpose: purposeName, createdAt: new Date() }], $slice: -40 } } });
    return res.status(200).json({ url: stored.url, ...(purpose.kind === "image" ? { width: prepared.width, height: prepared.height, before: prepared.before, after: prepared.after, optimized: prepared.optimized } : { size: prepared.size }) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    console.error("Media upload error:", error.message);
    return res.status(500).json({ message: "The file could not be uploaded. Please try again." });
  }
}
router.post("/media", protect, handleMediaUpload);
router.post("/upload", protect, handleMediaUpload);

module.exports = router;
