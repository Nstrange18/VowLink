const crypto = require("crypto");
const User = require("../models/User");
const WhatsAppSendLedger = require("../models/WhatsAppSendLedger");
const WhatsAppSendPackPurchase = require("../models/WhatsAppSendPackPurchase");
const { ensureIndexes } = require("./ensureIndexes");
const { runRsvpTransaction: runTransaction } = require("./rsvpTransactions");

const DEFAULT_INCLUDED_WHATSAPP_SENDS = 100;
const WALLET_FIELDS = "tier whatsappCloudIncludedSends whatsappCloudExtraSends whatsappCloudSendsUsed whatsappEventSendsUsed";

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

// Purchased credits spent by event One-Sends are counted apart from the original
// wedding's counter, so an event can never draw on the wedding's complimentary sends.
const getWhatsAppEventSendsUsed = (user = {}) => {
  const value = Number(user.whatsappEventSendsUsed);
  return Number.isFinite(value) ? value : 0;
};

// The account's two balances. Complimentary sends exist only on the original wedding
// Pro plan and only the original wedding spends them, first. Everything else draws on
// purchased credits, which are shared by the wedding and every event on the account.
const getWhatsAppWallet = (user = {}) => {
  const complimentary = user.tier === "pro" ? getWhatsAppIncludedSends(user) : 0;
  const purchased = getWhatsAppExtraSends(user);
  const weddingUsed = getWhatsAppSendsUsed(user);
  const eventUsed = getWhatsAppEventSendsUsed(user);
  const purchasedUsed = Math.max(0, weddingUsed - complimentary) + eventUsed;
  return {
    complimentary, complimentaryUsed: Math.min(weddingUsed, complimentary),
    complimentaryRemaining: Math.max(0, complimentary - weddingUsed),
    purchased, purchasedUsed, purchasedRemaining: Math.max(0, purchased - purchasedUsed),
    weddingUsed, eventUsed,
  };
};

// What the original wedding dashboard shows and spends: its complimentary sends plus
// the shared purchased credits, less what events have already spent from them.
const getWhatsAppUsage = (user = {}) => {
  const included = getWhatsAppIncludedSends(user);
  const extra = getWhatsAppExtraSends(user);
  const used = getWhatsAppSendsUsed(user) + getWhatsAppEventSendsUsed(user);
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
        { $add: [{ $ifNull: ["$whatsappCloudSendsUsed", 0] }, { $ifNull: ["$whatsappEventSendsUsed", 0] }] },
        { $add: [{ $ifNull: ["$whatsappCloudIncludedSends", DEFAULT_INCLUDED_WHATSAPP_SENDS] }, { $ifNull: ["$whatsappCloudExtraSends", 0] }] },
      ] },
    }, { $inc: { whatsappCloudSendsUsed: 1 } }, { new: true });
    const balance = user || await User.findById(userId).select(WALLET_FIELDS);
    return { reserved: Boolean(user), user, usage: getWhatsAppUsage(balance || {}) };
  }
  const current = await User.findById(userId).select(WALLET_FIELDS);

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
        whatsappCloudSendsUsed: getWhatsAppSendsUsed(current) + 1,
      },
    },
    { new: true },
  ).select(WALLET_FIELDS);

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
    const balance = user || await User.findById(userId).select(WALLET_FIELDS);
    return getWhatsAppUsage(balance || {});
  }
  const current = await User.findById(userId).select(WALLET_FIELDS);
  const usage = getWhatsAppUsage(current || {});
  if (!current || getWhatsAppSendsUsed(current) <= 0) return usage;

  const user = await User.findByIdAndUpdate(
    userId,
    {
      $set: {
        whatsappCloudIncludedSends: usage.included,
        whatsappCloudExtraSends: usage.extra,
        whatsappCloudSendsUsed: getWhatsAppSendsUsed(current) - 1,
      },
    },
    { new: true },
  ).select(WALLET_FIELDS);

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

const addWhatsAppExtraSends = async (userId, sends, session = null) => {
  const quantity = Number(sends);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error("Invalid WhatsApp send pack quantity.");
  }

  const user = await User.findByIdAndUpdate(
    userId,
    {
      $inc: { whatsappCloudExtraSends: quantity },
    },
    { new: true, ...(session ? { session } : {}) },
  );

  if (!user) {
    throw new Error("User not found.");
  }

  return user;
};

// Event One-Send wallet: purchased credits only. An event Pro plan includes no sends,
// and the original wedding Pro plan's complimentary sends stay with that wedding.
// Purchased credits live on the account, so they are shared, never duplicated.
// Before 18 Dec 2026 event sends drew on the wedding counter (and so on a legacy Pro's
// complimentary sends first). Those reservations carry no creditPool and are released
// back to that counter; new ones carry creditPool "purchased".
const getEventWhatsAppUsage = (user = {}) => {
  const wallet = getWhatsAppWallet(user);
  return { included: 0, extra: wallet.purchased, limit: wallet.purchased, used: wallet.purchasedUsed, remaining: wallet.purchasedRemaining,
    weddingComplimentaryRemaining: wallet.complimentaryRemaining };
};
const COMPLIMENTARY_EXPR = { $cond: [{ $eq: ["$tier", "pro"] }, { $ifNull: ["$whatsappCloudIncludedSends", DEFAULT_INCLUDED_WHATSAPP_SENDS] }, 0] };
const PURCHASED_USED_EXPR = { $add: [
  { $max: [0, { $subtract: [{ $ifNull: ["$whatsappCloudSendsUsed", 0] }, COMPLIMENTARY_EXPR] }] },
  { $ifNull: ["$whatsappEventSendsUsed", 0] },
] };
const EVENT_CREDIT_POOL = "purchased";

// Reserves `count` purchased credits in one conditional update: all or nothing, so two
// simultaneous batches can never overdraw the balance.
const reserveEventWhatsAppCredits = async (userId, count, session) => {
  const quantity = Number(count);
  if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new Error("Invalid WhatsApp credit quantity.");
  const user = await User.findOneAndUpdate({
    _id: userId,
    $expr: { $lte: [{ $add: [PURCHASED_USED_EXPR, quantity] }, { $ifNull: ["$whatsappCloudExtraSends", 0] }] },
  }, { $inc: { whatsappEventSendsUsed: quantity } }, { new: true, session }).select(WALLET_FIELDS);
  const balance = user || await User.findById(userId).select(WALLET_FIELDS).session(session || null);
  return { reserved: Boolean(user), pool: EVENT_CREDIT_POOL, usage: getEventWhatsAppUsage(balance || {}) };
};
// Returns credits to the counter they were reserved from. Callers guard each credit
// with a conditional state change first, so this runs at most once per credit.
const releaseEventWhatsAppCredits = async (userId, count, session, pool) => {
  const quantity = Number(count);
  if (!Number.isSafeInteger(quantity) || quantity <= 0) return null;
  const field = pool === EVENT_CREDIT_POOL ? "whatsappEventSendsUsed" : "whatsappCloudSendsUsed";
  const user = await User.findOneAndUpdate({ _id: userId, [field]: { $gte: quantity } },
    { $inc: { [field]: -quantity } }, { new: true, session }).select(WALLET_FIELDS);
  return getEventWhatsAppUsage(user || await User.findById(userId).select(WALLET_FIELDS) || {});
};

const applyWhatsAppSendPackPurchase = async ({ userId, reference, pack, workspaceId }) => {
  if (!pack) {
    throw new Error("Invalid WhatsApp send pack.");
  }

  // The purchase and its credits are saved together or not at all, so an interruption
  // can never leave a payment recorded without its credits.
  await ensureIndexes(WhatsAppSendPackPurchase);
  try {
    const user = await runTransaction(userId, async (session) => {
      await new WhatsAppSendPackPurchase({
        reference,
        userId,
        packId: pack.id,
        sends: pack.sends,
        amountInNgn: pack.priceInNgn,
        ...(workspaceId ? { workspaceId } : {}),
      }).save({ session });
      return addWhatsAppExtraSends(userId, pack.sends, session);
    });
    return { alreadyApplied: false, user };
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
};

module.exports = {
  DEFAULT_INCLUDED_WHATSAPP_SENDS,
  WHATSAPP_SEND_PACKS,
  addWhatsAppExtraSends,
  applyWhatsAppSendPackPurchase,
  getWhatsAppSendPack,
  getWhatsAppSendPacks,
  getWhatsAppUsage,
  getWhatsAppWallet,
  getEventWhatsAppUsage,
  EVENT_CREDIT_POOL,
  WALLET_FIELDS,
  reserveEventWhatsAppCredits,
  releaseEventWhatsAppCredits,
  reserveWhatsAppSendCredit,
  refundWhatsAppSendCredit,
  recordWhatsAppSend,
  getPhoneHash,
};
