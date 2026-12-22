// Synthetic Super Admin test data (Milestone 5). Local QA only: every account
// uses @example.test, every payment reference is marked synthetic, and nothing
// calls an outside service. Safe to run twice (it stops if already seeded).
//
// Inside the QA harness it runs on the open connection. On its own:
//   node scripts/admin-qa-seed.cjs "mongodb://127.0.0.1:27139/vowlink_events_qa"
// It refuses any database that is not on this computer.
const crypto = require("node:crypto");
const mongoose = require("mongoose");

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n) => new Date(Date.now() - n * DAY);
const ref = (kind) => `vowlink-${kind}-${crypto.randomUUID()}`;

async function backdate(Model, id, createdAt) { await Model.collection.updateOne({ _id: id }, { $set: { createdAt, updatedAt: createdAt } }); }

async function seed({ password } = {}) {
  const User = require("../models/User");
  if (await User.exists({ email: "organizer-qa-1@example.test" })) { console.log("Admin QA data already present."); return; }
  const bcrypt = require("bcryptjs");
  const hash = password || await bcrypt.hash("EventsLocalOnly123!", 10);
  const Workspace = require("../models/EventWorkspace");
  const Purchase = require("../models/EventPurchase");
  const Entitlement = require("../models/EventEntitlement");
  const Pack = require("../models/WhatsAppPackCheckout");
  const VendorProfile = require("../models/VendorProfile");
  const VendorPayment = require("../models/VendorPayment");
  const VendorInquiry = require("../models/VendorInquiry");
  const { PLAN_PRICES_NGN } = require("../utils/planPricing");
  const { checksFor } = require("../utils/vendorCatalog");
  const invitations = require("../services/workspaceInvitations");

  // Organizers with events of several types and states, joined over the last two months.
  const organizers = [];
  for (const [i, name, joined] of [[1, "Synthetic Tech Meetups", 58], [2, "Synthetic Graduation Committee", 34], [3, "Synthetic Office Events", 12], [4, "Synthetic Party Planner", 3]]) {
    const u = await User.create({ email: `organizer-qa-${i}@example.test`, password: hash, displayName: name, accountMode: "events", whatsappCloudExtraSends: i === 1 ? 50 : 0 });
    await backdate(User, u._id, daysAgo(joined));
    organizers.push(u);
  }
  // Two more original wedding couples (Classic and unpaid) for the original admin page.
  for (const [p1, p2, tier, joined] of [["Synthetic Ada", "Synthetic Tunde", "free", 40], ["Synthetic Zainab", "Synthetic Musa", "unpaid", 6]]) {
    const u = await User.create({ email: `${p1.split(" ")[1].toLowerCase()}-wedding-qa@example.test`, password: hash, partner1Name: p1, partner2Name: p2, tier, weddingDate: new Date("2031-12-12"), venue: "Synthetic venue", venueName: "Synthetic venue" });
    await backdate(User, u._id, daysAgo(joined));
  }

  const event = async (owner, type, shared, extra = {}) => {
    const details = type === "wedding" ? { wedding: { partner1Name: "Synthetic A", partner2Name: "Synthetic B" } } : type === "birthday" ? { birthday: { honoreeName: "Synthetic", organizerName: "Synthetic" } } : { host: { hostName: owner.displayName } };
    const e = await Workspace.create({ ownerUserId: owner._id, type, setupState: extra.draft ? "draft" : "ready", shared: { timezone: "Africa/Lagos", locationState: "to_be_announced", ...shared }, ...details,
      ...(extra.draft ? {} : { invitationSettings: { template: "minimalist", accent: "#1f3a5f", message: "Synthetic invitation for local testing.", published: Boolean(extra.published) } }), ...(extra.published ? { firstPublishedAt: daysAgo(extra.ago || 5) } : {}) });
    await backdate(Workspace, e._id, daysAgo(extra.ago || 5));
    for (let g = 0; g < (extra.guests || 0); g++) await invitations.createGuest(owner._id, e._id, crypto.randomUUID(), { guestName: `Synthetic guest ${g + 1}`, allowedGuests: 2, category: "Friend" });
    return e;
  };
  const buy = async (owner, workspace, tier, status, ago, extra = {}) => {
    const p = await Purchase.create({ workspaceId: workspace._id, userId: owner._id, tier, amountKobo: PLAN_PRICES_NGN[tier] * 100, currency: "NGN", pricingVersion: "synthetic-qa-seed", reference: ref("event"), email: owner.email,
      status, providerStatus: extra.providerStatus || (status === "success" || status === "duplicate" ? "success" : status === "failed" ? "failed" : ""), failureReason: extra.failureReason || "",
      ...(status === "success" || status === "duplicate" ? { paidAt: daysAgo(ago), paidAmountKobo: PLAN_PRICES_NGN[tier] * 100 } : {}), ...(extra.kind ? { kind: extra.kind, fromTier: extra.fromTier } : {}) });
    await backdate(Purchase, p._id, daysAgo(ago));
    return p;
  };

  const [tech, grads, office, party] = organizers;
  const meetup = await event(tech, "conference", { title: "Synthetic DevOps Night 2031", eventDate: "2031-03-20", locationName: "Synthetic hub, Yaba" }, { published: true, ago: 50, guests: 4 });
  const p1 = await buy(tech, meetup, "free", "success", 50);
  await Entitlement.create({ workspaceId: meetup._id, userId: tech._id, tier: "free", purchaseId: p1._id, reference: p1.reference, pricingVersion: "synthetic-qa-seed", activatedAt: daysAgo(50) });
  // Upgraded later from Classic to Plus.
  const up = await buy(tech, meetup, "plus", "success", 20, { kind: "upgrade", fromTier: "free" });
  await Entitlement.updateOne({ workspaceId: meetup._id }, { $set: { tier: "plus" }, $push: { upgrades: { fromTier: "free", toTier: "plus", purchaseId: up._id, reference: up.reference, pricingVersion: "synthetic-qa-seed", at: daysAgo(20) } } });
  await buy(tech, meetup, "plus", "duplicate", 20, { kind: "upgrade", fromTier: "free", failureReason: "Second charge for the same upgrade" });

  const graduation = await event(grads, "graduation", { title: "Synthetic Class of 2026 Graduation", eventDate: "2026-11-28", locationName: "Synthetic auditorium" }, { published: true, ago: 30, guests: 6 });
  const p2 = await buy(grads, graduation, "plus", "success", 30);
  await Entitlement.create({ workspaceId: graduation._id, userId: grads._id, tier: "plus", purchaseId: p2._id, reference: p2.reference, pricingVersion: "synthetic-qa-seed", activatedAt: daysAgo(30) });

  const retreat = await event(office, "corporate", { title: "Synthetic Staff Retreat" }, { draft: true, ago: 10 });
  await buy(office, retreat, "pro", "failed", 9, { failureReason: "Card declined (synthetic)" });
  const party1 = await event(party, "party", { title: "Synthetic Rooftop Party", eventDate: "2031-02-14" }, { ago: 2, guests: 3 });
  await buy(party, party1, "plus", "rejected", 1, { providerStatus: "success", failureReason: "Paid amount did not match the plan price (synthetic)" });

  // WhatsApp credit purchases.
  for (const [owner, workspace, status, ago] of [[tech, meetup, "success", 18], [grads, graduation, "success", 25], [party, party1, "failed", 1]]) {
    const pack = await Pack.create({ reference: ref("whatsapp"), userId: owner._id, workspaceId: workspace._id, packId: "whatsapp_50", sends: 50, amountKobo: 250000, email: owner.email, status, failureReason: status === "failed" ? "Bank declined (synthetic)" : "" });
    await backdate(Pack, pack._id, daysAgo(ago));
  }

  // Vendors: one waiting for review, one on a free trial, a listing ending soon, and listing payments.
  const waiting = await User.create({ email: "vendor-pending-qa@example.test", password: hash, displayName: "Synthetic Sound & Lights", accountMode: "events" });
  await VendorProfile.create({ userId: waiting._id, slug: "synthetic-sound-lights-qa", status: "pending_review", businessName: "Synthetic Sound & Lights", tagline: "PA systems, DJs and stage lighting",
    description: "Synthetic sample vendor waiting for review. Not a real business.", categories: ["music_entertainment"], services: ["DJ", "Sound system", "Lighting"], primaryCity: "Lagos", serviceAreas: ["Ogun"], priceFromNgn: 250000,
    contacts: { publicEmail: waiting.email, phone: "2348000000001", whatsapp: "2348000000001" }, verification: { note: "CAC registration RC-SYNTHETIC-0001 (synthetic). Happy to share past event videos.", checks: checksFor("music_entertainment").map((c) => ({ ...c, verified: false })) },
    review: { submittedAt: daysAgo(1) }, activity: [{ by: "vendor", action: "Submitted for review", at: daysAgo(1) }] }).catch(async (error) => {
      // Category keys come from the catalog; fall back to "other" if this one is not in it.
      if (!String(error.message).includes("categories")) throw error;
      await VendorProfile.create({ userId: waiting._id, slug: "synthetic-sound-lights-qa", status: "pending_review", businessName: "Synthetic Sound & Lights", tagline: "PA systems, DJs and stage lighting",
        description: "Synthetic sample vendor waiting for review. Not a real business.", categories: [require("../utils/vendorCatalog").CATEGORY_KEYS.at(-1)], services: ["DJ", "Sound system"], primaryCity: "Lagos", priceFromNgn: 250000,
        contacts: { publicEmail: waiting.email, phone: "2348000000001" }, verification: { note: "CAC registration RC-SYNTHETIC-0001 (synthetic).", checks: [] }, review: { submittedAt: daysAgo(1) } });
    });
  const now = new Date();
  const golden = await VendorProfile.findOne({ slug: "golden-hour-studios-qa" });
  const ada = await VendorProfile.findOne({ slug: "ada-s-kitchen-qa" });
  const bloom = await VendorProfile.findOne({ slug: "bloom-lace-decor-qa" });
  if (ada) await VendorProfile.updateOne({ _id: ada._id }, { $set: { "listing.trialSlot": 1, "listing.trialOfferedAt": daysAgo(10), "listing.trialAuthorizedAt": daysAgo(10), "listing.trialEndsAt": new Date(now.getTime() + 20 * DAY), "listing.paidThrough": null, "listing.visibleUntil": new Date(now.getTime() + 20 * DAY) } });
  if (bloom) await VendorProfile.updateOne({ _id: bloom._id }, { $set: { "listing.paidThrough": new Date(now.getTime() + 3 * DAY), "listing.visibleUntil": new Date(now.getTime() + 3 * DAY) } });
  if (golden) {
    for (const [status, ago] of [["success", 15], ["failed", 16]]) {
      const pay = await VendorPayment.create({ reference: ref("vendor"), userId: golden.userId, profileId: golden._id, email: "vendor-sample-1@example.test", amountKobo: 300000, periodDays: 30, pricingVersion: "synthetic-qa-seed", status,
        failureReason: status === "failed" ? "Insufficient funds (synthetic)" : "", ...(status === "success" ? { paidAt: daysAgo(ago), periodEnd: new Date(now.getTime() + 15 * DAY), settledVia: "verify" } : {}) });
      await backdate(VendorPayment, pay._id, daysAgo(ago));
    }
    await VendorInquiry.create({ profileId: golden._id, vendorUserId: golden.userId, name: "Synthetic Client", email: "client-qa@example.test", eventType: "Wedding", eventDate: "2031-05-02", guests: 250, message: "Synthetic inquiry: are you free for a full-day wedding?", senderHash: "synthetic" });
    await require("../services/notifications").notifySafely(golden.userId, { audience: "vendor", kind: "vendor_inquiry", title: "New inquiry", body: "Synthetic Client sent you a message about an event on 2031-05-02.", link: "/vendor/inquiries" });
  }

  // Reports: two anonymous serious reports on a vendor (escalated, not auto-hidden)
  // and a report on a published event.
  const moderation = require("../services/moderation");
  if (ada) {
    for (const [reason, message, hash] of [["scam_pricing", "Synthetic report: asked for full payment to a personal account before confirming.", "qa-hash-a"], ["fake_listing", "Synthetic report: these food photos look like stock images.", "qa-hash-b"]]) {
      await require("../models/VendorReport").create({ profileId: ada._id, reason, message, reporterHash: hash });
      await moderation.fileReport({ targetType: "vendor", targetId: ada._id, targetLabel: ada.businessName, reason, message, reporterHash: hash });
    }
  }
  await moderation.fileReport({ targetType: "event", targetId: meetup._id, targetLabel: "Synthetic DevOps Night 2031", reason: "spam_event", message: "Synthetic report: this event page is advertising an unrelated crypto scheme.", reporterEmail: "reporter-qa@example.test", reporterHash: "qa-hash-c" });
  console.log("Admin QA data: 4 organizers, 2 more wedding couples, payments (paid, upgrade, duplicate, failed, unapplied), WhatsApp packs, a vendor waiting for review, a trial, reports.");
}

module.exports = { seed };

if (require.main === module) {
  const uri = process.argv[2];
  const { isLocalMongoUri } = require("../utils/runtimeSafety");
  if (!uri || !isLocalMongoUri(uri)) { console.error("Give a local MongoDB URI (127.0.0.1 or localhost)."); process.exit(1); }
  mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 }).then(() => seed()).catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => mongoose.disconnect());
}
