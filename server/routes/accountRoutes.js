const express = require("express");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");
const { protect } = require("../middleware/auth");
const { validateIdentityRegistration } = require("../utils/eventContracts");
const { accountPublic, accountSession } = require("../utils/accountSession");
const { welcomeState } = require("../utils/welcomeTour");
const { eraseAccount } = require("../services/accountDeletion");
const router = express.Router();
const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 15, standardHeaders: true, legacyHeaders: false });
// Guards the password check against guessing from a signed-in device.
const deleteLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, keyGenerator: (req) => String(req.user.id), standardHeaders: true, legacyHeaders: false, message: { message: "Too many attempts. Please wait 15 minutes and try again." } });
// Account deletion for any account, including event-only ones.
router.delete("/", protect, deleteLimiter, async (req, res) => {
  try {
    const { confirmPassword } = req.body || {};
    if (typeof confirmPassword !== "string" || !confirmPassword) return res.status(400).json({ message: "Please enter your password to confirm account deletion." });
    const user = await require("../models/User").findById(req.user.id).select("password role").lean();
    if (!user) return res.status(404).json({ message: "User not found" });
    if (user.role === "admin") return res.status(409).json({ message: "Staff accounts cannot be deleted here." });
    if (!(await bcrypt.compare(confirmPassword, user.password))) return res.status(400).json({ message: "Incorrect password. Account deletion canceled." });
    await eraseAccount(user._id);
    return res.json({ message: "Your VowLink account has been successfully deleted." });
  } catch (error) {
    return res.status(error.status || 500).json({ message: error.status ? error.message : "Failed to delete account" });
  }
});
router.post("/register", registerLimiter, async (req, res) => {
  try {
    const input = await validateIdentityRegistration(req.body);
    const User = require("../models/User");
    await User.init();
    if (await User.findOne({ email: input.email })) return res.status(400).json({ message: "An account with this email already exists." });
    const user = await User.create({ ...input, password: await bcrypt.hash(input.password, 12), role: "user", accountMode: "events" });
    return res.status(201).json({ message: "Account created successfully", ...accountSession(user) });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.email) return res.status(400).json({ message: "An account with this email already exists." });
    if (["ValidationError", "StrictModeError"].includes(error.name)) return res.status(400).json({ message: "Check your account details.", fields: Object.keys(error.errors || {}) });
    return res.status(500).json({ message: "Unable to create account. Please try again." });
  }
});
router.get("/session", protect, async (req, res) => {
  try {
    const user = await require("../models/User").findById(req.user.id);
    if (!user) return res.status(401).json({ message: "Account no longer exists." });
    if (user.accountStatus?.state === "suspended") return res.status(403).json({ message: "This account is suspended. Contact VowLink support.", code: "ACCOUNT_SUSPENDED" });
    return res.json(accountPublic(user));
  } catch { return res.status(500).json({ message: "Could not load account." }); }
});
// The one-time welcome to the new VowLink for accounts that existed before launch.
router.get("/welcome", protect, async (req, res) => {
  try {
    const user = await require("../models/User").findById(req.user.id).select("accountMode partner1Name partner2Name createdAt welcomeSeenAt accountStatus").lean();
    if (!user) return res.status(401).json({ message: "Account no longer exists." });
    const wedding = user.accountMode !== "events" && Boolean(user.partner1Name && user.partner2Name);
    const hasSomething = user.accountStatus?.state !== "suspended" && (wedding || Boolean(await require("../models/EventWorkspace").exists({ ownerUserId: user._id })));
    return res.json({ ...welcomeState(user, hasSomething), wedding });
  } catch { return res.status(500).json({ message: "Could not load the welcome." }); }
});
router.post("/welcome/seen", protect, async (req, res) => {
  try {
    await require("../models/User").updateOne({ _id: req.user.id, welcomeSeenAt: null }, { $set: { welcomeSeenAt: new Date() } });
    return res.status(204).end();
  } catch { return res.status(500).json({ message: "Could not save that." }); }
});
module.exports = router;
