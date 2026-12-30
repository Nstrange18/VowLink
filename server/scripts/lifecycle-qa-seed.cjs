// Synthetic event-lifecycle test data (Milestone 6). Local QA only: one
// @example.test organizer whose events sit at each lifecycle stage, so the
// retention preview has something to show. Payments are marked synthetic.
// Safe to run twice (it stops if already seeded).
//
// Inside the QA harness it runs on the open connection. On its own:
//   node scripts/lifecycle-qa-seed.cjs "mongodb://127.0.0.1:27139/vowlink_events_qa"
// It refuses any database that is not on this computer.
const crypto = require("node:crypto");
const mongoose = require("mongoose");

const DAY = 24 * 60 * 60 * 1000;
const dateOffset = (days) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

async function seed({ password } = {}) {
  const User = require("../models/User");
  const email = "lifecycle-qa@example.test";
  if (await User.exists({ email })) { console.log("Lifecycle QA data already present."); return; }
  const bcrypt = require("bcryptjs");
  const Workspace = require("../models/EventWorkspace");
  const Purchase = require("../models/EventPurchase");
  const Entitlement = require("../models/EventEntitlement");
  const RSVP = require("../models/RSVP");
  const { PLAN_PRICES_NGN } = require("../utils/planPricing");
  const invitations = require("../services/workspaceInvitations");
  const owner = await User.create({ email, password: password || await bcrypt.hash("EventsLocalOnly123!", 10), displayName: "Synthetic Lifecycle Organizer", accountMode: "events" });

  async function paidEvent(title, type, eventDate, lifecycle, guests = 4) {
    const event = await Workspace.create({ ownerUserId: owner._id, type, setupState: "ready",
      shared: { title, eventDate, startTime: "16:00", timezone: "Africa/Lagos", locationState: "specified", locationName: "Synthetic Hall", locationAddress: "Lagos" },
      host: { hostName: "Synthetic Lifecycle Co." }, invitationSettings: { template: "minimalist", accent: "#1f3a5f", message: "Synthetic lifecycle invitation.", published: true }, firstPublishedAt: new Date(Date.now() - 120 * DAY) });
    const reference = `vowlink-event-synthetic-${crypto.randomUUID()}`;
    const purchase = await Purchase.create({ workspaceId: event._id, userId: owner._id, tier: "plus", amountKobo: PLAN_PRICES_NGN.plus * 100, currency: "NGN", pricingVersion: "synthetic", reference, email, status: "success", paidAt: new Date(Date.now() - 120 * DAY) });
    await Entitlement.create({ workspaceId: event._id, userId: owner._id, tier: "plus", purchaseId: purchase._id, reference, pricingVersion: "synthetic", activatedAt: new Date(Date.now() - 120 * DAY) });
    for (let i = 1; i <= guests; i++) {
      const guest = await invitations.createGuest(owner._id, event._id, crypto.randomUUID(), { guestName: `Synthetic Guest ${i}`, phoneNumber: `+23480000010${i}`, email: `guest-${i}@example.test`, allowedGuests: 2, category: "Friend" });
      if (i % 2) await RSVP.create({ workspaceId: event._id, invitationId: guest.id, currentKey: `workspace:${guest.id}`, guestName: `Synthetic Guest ${i}`, phone: `+23480000010${i}`, attending: "Yes", numberOfGuests: 2, headcountConfirmed: true });
    }
    if (lifecycle) await Workspace.collection.updateOne({ _id: event._id }, { $set: { lifecycle } });
    return event;
  }
  await paidEvent("Synthetic Product Launch (in 3 weeks)", "conference", dateOffset(21));
  await paidEvent("Synthetic Alumni Dinner (ended 25 days ago)", "dinner", dateOffset(-25));
  await paidEvent("Synthetic Tech Summit (ended 40 days ago)", "conference", dateOffset(-40));
  await paidEvent("Synthetic Graduation (archived, ended 82 days ago)", "graduation", dateOffset(-82), { status: "active", archivedAt: new Date(Date.now() - 52 * DAY), archivedBy: "system" });
  await paidEvent("Synthetic Gala (archived, ended 100 days ago)", "party", dateOffset(-100), { status: "active", archivedAt: new Date(Date.now() - 70 * DAY), archivedBy: "system" });
  await paidEvent("Synthetic Workshop (postponed, new date to be announced)", "seminar", dateOffset(10), { status: "postponed", dateToBeAnnounced: true, statusNote: "Venue unavailable", statusChangedAt: new Date() });
  await paidEvent("Synthetic Retreat (cancelled)", "corporate", dateOffset(30), { status: "cancelled", cancelledAt: new Date(Date.now() - 2 * DAY), statusNote: "Speaker withdrew", statusChangedAt: new Date(Date.now() - 2 * DAY) });
  console.log("Lifecycle QA data: lifecycle-qa@example.test with upcoming, ended, archived, postponed and cancelled events.");
}

module.exports = { seed };

if (require.main === module) {
  const uri = process.argv[2];
  const { isLocalMongoUri } = require("../utils/runtimeSafety");
  if (!uri || !isLocalMongoUri(uri)) { console.error("Give a local MongoDB URI (127.0.0.1 or localhost)."); process.exit(1); }
  mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 }).then(() => seed()).catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => mongoose.disconnect());
}
