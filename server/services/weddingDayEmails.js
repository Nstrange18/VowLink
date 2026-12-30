const User = require("../models/User");
const { sendWeddingDayCongratulationsEmail } = require("../utils/email");
const { scheduledEmailsEnabled } = require("../utils/runtimeSafety");

const CHECK_EVERY_MS = 12 * 60 * 60 * 1000;
// A claim older than this belongs to a server that stopped mid-send; another run may retry it.
// Kept well above the 10-second provider timeout so a slow send is never claimed twice.
const CLAIM_EXPIRES_MS = 60 * 60 * 1000;
const MARK_SENT_ATTEMPTS = 3;

const isWeddingToday = (weddingDate, today) => {
  const wDate = new Date(weddingDate);
  const wYear = wDate.getUTCFullYear();
  const wMonth = wDate.getUTCMonth();
  const wDay = wDate.getUTCDate();
  return (wYear === today.getFullYear() && wMonth === today.getMonth() && wDay === today.getDate()) ||
    (wYear === today.getUTCFullYear() && wMonth === today.getUTCMonth() && wDay === today.getUTCDate());
};

const claimFilter = (id, now) => ({
  _id: id,
  weddingEmailSent: { $ne: true },
  $or: [
    { weddingEmailClaimedAt: null },
    { weddingEmailClaimedAt: { $lt: new Date(now.getTime() - CLAIM_EXPIRES_MS) } },
  ],
});

// Releases only our own claim, so a newer claim by another server is never cleared.
const releaseClaim = async (id, claimedAt) => {
  try {
    await User.updateOne({ _id: id, weddingEmailClaimedAt: claimedAt }, { $set: { weddingEmailClaimedAt: null } });
  } catch {
    // If release fails the claim simply expires and a later run retries.
    console.error("[SCHEDULER] Could not release a wedding-day email claim; it will expire.");
  }
};

// The email was accepted: record it. Retried, because failing here is what could cause a second email.
// If every attempt fails, the claim is left in place (never released), so other servers keep skipping
// it until it expires.
const markSent = async (id) => {
  for (let attempt = 1; attempt <= MARK_SENT_ATTEMPTS; attempt += 1) {
    try {
      await User.updateOne({ _id: id }, { $set: { weddingEmailSent: true, weddingEmailClaimedAt: null } });
      return true;
    } catch {
      if (attempt < MARK_SENT_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
    }
  }
  console.error("[SCHEDULER] Wedding-day email was accepted but could not be marked as sent.");
  return false;
};

const sendOne = async (user) => {
  const claimedAt = new Date();
  // Claim the email atomically. If another server holds a live claim or already sent it, skip.
  const claimed = await User.findOneAndUpdate(claimFilter(user._id, claimedAt), { $set: { weddingEmailClaimedAt: claimedAt } }, { new: true });
  if (!claimed) return;

  let result;
  try {
    result = await sendWeddingDayCongratulationsEmail({
      coupleEmail: user.email,
      coupleName: `${user.partner1Name} & ${user.partner2Name}`,
    });
  } catch {
    result = { accepted: false };
  }

  // Provider acceptance is not proof of inbox delivery. Retry only on the normal cadence.
  if (!result?.accepted) {
    await releaseClaim(user._id, claimedAt);
    return;
  }
  if (await markSent(user._id)) console.log("[SCHEDULER] Wedding day email accepted by provider.");
};

const checkWeddingDaysToday = async () => {
  let users;
  try {
    users = await User.find({
      weddingDate: { $ne: null },
      weddingEmailSent: { $ne: true },
      // Cancelled weddings, and postponed ones waiting for a new date, get no wedding-day email.
      "weddingLifecycle.status": { $ne: "cancelled" },
      "weddingLifecycle.dateToBeAnnounced": { $ne: true },
    });
  } catch {
    console.error("[SCHEDULER] Wedding day email check failed.");
    return;
  }

  const today = new Date();
  for (const user of users) {
    if (!isWeddingToday(user.weddingDate, today)) continue;
    // One couple's failure never stops the others.
    try {
      await sendOne(user);
    } catch {
      console.error("[SCHEDULER] Wedding day email check failed for one couple.");
    }
  }
};

// Starts the job only where scheduled emails are switched on (production by default).
const startWeddingDayScheduler = () => {
  if (!scheduledEmailsEnabled()) {
    console.log("[SCHEDULER] Wedding-day emails are off in this environment (set ENABLE_SCHEDULED_EMAILS=true to turn on).");
    return null;
  }
  checkWeddingDaysToday();
  return setInterval(checkWeddingDaysToday, CHECK_EVERY_MS);
};

module.exports = { checkWeddingDaysToday, startWeddingDayScheduler, CLAIM_EXPIRES_MS };
