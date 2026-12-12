const crypto = require("crypto");
const User = require("../models/User");
const WhatsAppSendLedger = require("../models/WhatsAppSendLedger");
const WhatsAppSendPackPurchase = require("../models/WhatsAppSendPackPurchase");

const DEFAULT_INCLUDED_WHATSAPP_SENDS = 100;

const WHATSAPP_SEND_PACKS = {
  whatsapp_100: {
    id: "whatsapp_100",
    sends: 100,
    priceInNgn: 5000,
    label: "100 WhatsApp sends",
  },
  whatsapp_250: {
    id: "whatsapp_250",
    sends: 250,
    priceInNgn: 12000,
    label: "250 WhatsApp sends",
  },
  whatsapp_500: {
    id: "whatsapp_500",
    sends: 500,
    priceInNgn: 22000,
    label: "500 WhatsApp sends",
  },
};

const getWhatsAppSendPacks = () => Object.values(WHATSAPP_SEND_PACKS);

const getWhatsAppSendPack = (packId) => WHATSAPP_SEND_PACKS[packId] || null;

const getWhatsAppIncludedSends = (user = {}) => {
  const value = Number(user.whatsappCloudIncludedSends);
  return Number.isFinite(value) ? value : DEFAULT_INCLUDED_WHATSAPP_SENDS;
};

const getWhatsAppExtraSends = (user = {}) => {
  const value = Number(user.whatsappCloudExtraSends);
  return Number.isFinite(value) ? value : 0;
};

const getWhatsAppSendsUsed = (user = {}) => {
  const value = Number(user.whatsappCloudSendsUsed);
  return Number.isFinite(value) ? value : 0;
};

const getWhatsAppUsage = (user = {}) => {
  const included = getWhatsAppIncludedSends(user);
  const extra = getWhatsAppExtraSends(user);
  const used = getWhatsAppSendsUsed(user);
  const limit = included + extra;

  return {
    included,
    extra,
    limit,
    used,
    remaining: Math.max(0, limit - used),
  };
};

const reserveWhatsAppSendCredit = async (userId, { atomic = true } = {}) => {
  if (atomic) {
    const user = await User.findOneAndUpdate({
      _id: userId, tier: "pro",
      $expr: { $lt: [
        { $ifNull: ["$whatsappCloudSendsUsed", 0] },
        { $add: [{ $ifNull: ["$whatsappCloudIncludedSends", DEFAULT_INCLUDED_WHATSAPP_SENDS] }, { $ifNull: ["$whatsappCloudExtraSends", 0] }] },
      ] },
    }, { $inc: { whatsappCloudSendsUsed: 1 } }, { new: true });
    const balance = user || await User.findById(userId).select("tier whatsappCloudIncludedSends whatsappCloudExtraSends whatsappCloudSendsUsed");
    return { reserved: Boolean(user), user, usage: getWhatsAppUsage(balance || {}) };
  }
  const current = await User.findById(userId).select(
    "tier whatsappCloudIncludedSends whatsappCloudExtraSends whatsappCloudSendsUsed",
  );

  if (!current || current.tier !== "pro") {
    return {
      reserved: false,
      usage: getWhatsAppUsage(current || {}),
    };
  }

  const usage = getWhatsAppUsage(current);
  if (usage.remaining <= 0) {
    return {
      reserved: false,
      usage,
    };
  }

  const user = await User.findByIdAndUpdate(
    userId,
    {
      $set: {
        whatsappCloudIncludedSends: usage.included,
        whatsappCloudExtraSends: usage.extra,
        whatsappCloudSendsUsed: usage.used + 1,
      },
    },
    { new: true },
  ).select("whatsappCloudIncludedSends whatsappCloudExtraSends whatsappCloudSendsUsed");

  return {
    reserved: true,
    usage: getWhatsAppUsage(user),
    user,
  };
};

const refundWhatsAppSendCredit = async (userId, { atomic = true } = {}) => {
  if (atomic) {
    const user = await User.findOneAndUpdate({ _id: userId, whatsappCloudSendsUsed: { $gt: 0 } },
      { $inc: { whatsappCloudSendsUsed: -1 } }, { new: true });
    const balance = user || await User.findById(userId).select("whatsappCloudIncludedSends whatsappCloudExtraSends whatsappCloudSendsUsed");
    return getWhatsAppUsage(balance || {});
  }
  const current = await User.findById(userId).select(
    "whatsappCloudIncludedSends whatsappCloudExtraSends whatsappCloudSendsUsed",
  );
  const usage = getWhatsAppUsage(current || {});
  if (!current || usage.used <= 0) return usage;

  const user = await User.findByIdAndUpdate(
    userId,
    {
      $set: {
        whatsappCloudIncludedSends: usage.included,
        whatsappCloudExtraSends: usage.extra,
        whatsappCloudSendsUsed: usage.used - 1,
      },
    },
    { new: true },
  ).select("whatsappCloudIncludedSends whatsappCloudExtraSends whatsappCloudSendsUsed");

  return getWhatsAppUsage(user || {});
};

const getPhoneHash = (normalizedPhone) => {
  const secret = process.env.WHATSAPP_USAGE_HASH_SECRET || process.env.JWT_SECRET || "vowlink-whatsapp-usage";
  return crypto
    .createHmac("sha256", secret)
    .update(String(normalizedPhone || ""))
    .digest("hex");
};

const recordWhatsAppSend = async ({ userId, invitation, normalizedPhone, messageId }) => {
  return WhatsAppSendLedger.create({
    userId,
    invitationId: invitation._id,
    phoneHash: getPhoneHash(normalizedPhone),
    phoneLast4: String(normalizedPhone || "").slice(-4),
    whatsappMessageId: messageId || "",
    status: "accepted",
    metadata: {
      guestName: invitation.guestName || "",
      provider: "cloud_api",
    },
  });
};

const addWhatsAppExtraSends = async (userId, sends) => {
  const quantity = Number(sends);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error("Invalid WhatsApp send pack quantity.");
  }

  const user = await User.findByIdAndUpdate(
    userId,
    {
      $inc: { whatsappCloudExtraSends: quantity },
    },
    { new: true },
  );

  if (!user) {
    throw new Error("User not found.");
  }

  return user;
};

// Event One-Send wallet. Credits live on the account (the same fields legacy
// wedding sending uses), so purchased balances are shared, never duplicated.
// Included (complimentary) sends belong to legacy wedding Pro accounts only.
// The User schema stores 100 on every account by default, but only the legacy
// wedding Pro plan could ever spend them, so an account without that plan
// starts at 0 and buys credits. An event Pro plan includes no sends.
const eventIncludedSends = (user = {}) => (user.tier === "pro" ? getWhatsAppIncludedSends(user) : 0);
const getEventWhatsAppUsage = (user = {}) => {
  const included = eventIncludedSends(user);
  const extra = getWhatsAppExtraSends(user);
  const used = getWhatsAppSendsUsed(user);
  const limit = included + extra;
  return { included, extra, limit, used, remaining: Math.max(0, limit - used) };
};
const EVENT_INCLUDED_EXPR = { $cond: [{ $eq: ["$tier", "pro"] }, { $ifNull: ["$whatsappCloudIncludedSends", DEFAULT_INCLUDED_WHATSAPP_SENDS] }, 0] };
const WALLET_FIELDS = "tier whatsappCloudIncludedSends whatsappCloudExtraSends whatsappCloudSendsUsed";

// Reserves `count` credits in one conditional update: all or nothing, so two
// simultaneous batches can never overdraw the balance.
const reserveEventWhatsAppCredits = async (userId, count, session) => {
  const quantity = Number(count);
  if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new Error("Invalid WhatsApp credit quantity.");
  const user = await User.findOneAndUpdate({
    _id: userId,
    $expr: { $lte: [{ $add: [{ $ifNull: ["$whatsappCloudSendsUsed", 0] }, quantity] },
      { $add: [EVENT_INCLUDED_EXPR, { $ifNull: ["$whatsappCloudExtraSends", 0] }] }] },
  }, { $inc: { whatsappCloudSendsUsed: quantity } }, { new: true, session }).select(WALLET_FIELDS);
  const balance = user || await User.findById(userId).select(WALLET_FIELDS).session(session || null);
  return { reserved: Boolean(user), usage: getEventWhatsAppUsage(balance || {}) };
};
// Returns credits to the account. Callers guard each credit with a conditional
// state change first, so this runs at most once per credit.
const releaseEventWhatsAppCredits = async (userId, count, session) => {
  const quantity = Number(count);
  if (!Number.isSafeInteger(quantity) || quantity <= 0) return null;
  const user = await User.findOneAndUpdate({ _id: userId, whatsappCloudSendsUsed: { $gte: quantity } },
    { $inc: { whatsappCloudSendsUsed: -quantity } }, { new: true, session }).select(WALLET_FIELDS);
  return getEventWhatsAppUsage(user || await User.findById(userId).select(WALLET_FIELDS) || {});
};

const applyWhatsAppSendPackPurchase = async ({ userId, reference, pack, workspaceId }) => {
  if (!pack) {
    throw new Error("Invalid WhatsApp send pack.");
  }

  try {
    await WhatsAppSendPackPurchase.create({
      reference,
      userId,
      packId: pack.id,
      sends: pack.sends,
      amountInNgn: pack.priceInNgn,
      ...(workspaceId ? { workspaceId } : {}),
    });
  } catch (error) {
    if (error.code === 11000) {
      const existing = await WhatsAppSendPackPurchase.findOne({ reference }).select("userId");
      if (!existing || String(existing.userId) !== String(userId)) {
        throw new Error("This payment reference has already been used.");
      }
      const user = await User.findById(userId);
      if (!user) throw new Error("User not found.");
      return {
        alreadyApplied: true,
        user,
      };
    }
    throw error;
  }

  const user = await addWhatsAppExtraSends(userId, pack.sends);
  return {
    alreadyApplied: false,
    user,
  };
};

module.exports = {
  DEFAULT_INCLUDED_WHATSAPP_SENDS,
  WHATSAPP_SEND_PACKS,
  addWhatsAppExtraSends,
  applyWhatsAppSendPackPurchase,
  getWhatsAppSendPack,
  getWhatsAppSendPacks,
  getWhatsAppUsage,
  getEventWhatsAppUsage,
  reserveEventWhatsAppCredits,
  releaseEventWhatsAppCredits,
  reserveWhatsAppSendCredit,
  refundWhatsAppSendCredit,
  recordWhatsAppSend,
  getPhoneHash,
};
