// Serialises guest-list growth for one original wedding account. Every request that adds
// invitations or raises a party size bumps a counter on the account inside a transaction,
// then counts and writes. Two simultaneous requests conflict on that counter, so one waits
// and retries and sees the other's guests: the plan limit cannot be overrun by parallel
// or hand-crafted requests. A local standalone database falls back to an in-process lock.
const mongoose = require("mongoose");
const { runRsvpTransaction } = require("./rsvpTransactions");

async function withAccountGuestLock(userId, work) {
  return runRsvpTransaction(`wedding-guests:${userId}`, async (session) => {
    if (session) {
      await mongoose.connection.collection("users").updateOne(
        { _id: new mongoose.Types.ObjectId(String(userId)) },
        { $inc: { guestWriteRevision: 1 } },
        { session },
      );
    }
    return work(session);
  });
}
module.exports = { withAccountGuestLock };
