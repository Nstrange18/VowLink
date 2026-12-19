// Open registration for public events, alongside private personal invitations.
// A registration creates an ordinary guest invitation (source "registration")
// with an "attending" response, so counts, check-in and exports treat it like
// any other guest. Each registrant receives only their own personal link.
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const EventWorkspace = require("../models/EventWorkspace");
const WorkspaceInvitation = require("../models/WorkspaceInvitation");
const RSVP = require("../models/RSVP");
const User = require("../models/User");
const { invitationsEnabled } = require("../utils/eventInvitationContracts");
const { attachEntitlement, entitlementOf } = require("../utils/workspaceFeatures");
const { detailKey } = require("../utils/eventContracts");
const { guestLimit, planFor } = require("../utils/eventPlans");
const { ensureIndexes } = require("../utils/ensureIndexes");
const inv = require("./workspaceInvitations");

const fail = inv.fail;
const UNAVAILABLE = "Registration is not available for this event.";
const ALREADY = "This email or phone number is already registered for this event. Use the personal link you received when you registered, or contact the organizer.";

// Published, paid, ready events whose organizer switched registration on.
async function registrationEvent(slug, session) {
  if (!invitationsEnabled() || typeof slug !== "string" || !/^[a-f0-9]{24}$/.test(slug)) throw fail(404, UNAVAILABLE);
  const event = await EventWorkspace.findOne({ "invitationSettings.registration.slug": slug, "invitationSettings.registration.enabled": true, "invitationSettings.published": true, "adminRestriction.restricted": { $ne: true }, dataSource: "workspace", setupState: "ready" }).session(session || null);
  if (!event || !await User.exists({ _id: event.ownerUserId, role: "user" }).session(session || null)) throw fail(404, UNAVAILABLE);
  if (!entitlementOf(await attachEntitlement(event, session))) throw fail(404, UNAVAILABLE);
  // Completed, cancelled and archived events stop taking registrations.
  if (!require("../utils/eventLifecycle").guestAccess(event).rsvp) throw fail(404, UNAVAILABLE);
  return event;
}
// Places left: the lower of the plan's remaining people and the organizer's cap.
async function placesLeft(event, session) {
  const config = inv.settings(event);
  const tier = entitlementOf(event)?.tier;
  const planLeft = guestLimit(tier) - await inv.admittedPeople(event._id, session);
  let capLeft = Infinity;
  if (config.registration.maxPeople) {
    const [registered] = await WorkspaceInvitation.aggregate([{ $match: { workspaceId: event._id, revokedAt: null, source: "registration" } }, { $group: { _id: null, people: { $sum: "$allowedGuests" } } }]).session(session || null);
    capLeft = config.registration.maxPeople - (registered?.people || 0);
  }
  return Math.max(0, Math.min(planLeft, capLeft));
}
const closed = config => Boolean(config.rsvpDeadline && Date.now() > new Date(config.rsvpDeadline).getTime());

async function publicRegistration(slug) {
  const event = await registrationEvent(slug);
  const config = inv.settings(event);
  const left = await placesLeft(event);
  return { event: { type: event.type, shared: event.shared, [detailKey(event.type)]: event[detailKey(event.type)] }, settings: inv.publicSettings(config, event),
    // Only the general programme: gift details and guest wishes stay with invited guests.
    content: (({ schedule, faq, gallery }) => ({ schedule, faq, gallery }))(await require("./workspaceContent").publicContent(event)),
    // Never the exact count: only whether a party of each size still fits.
    registration: { open: !closed(config) && left > 0, closed: closed(config), full: left <= 0, partyMax: Math.max(1, Math.min(config.registration.partyMax, left)) } };
}

async function register(slug, input) {
  inv.only(input, ["guestName", "email", "phone", "partySize"]);
  const guestName = inv.text(input.guestName, "your name", 160);
  const email = inv.normalizeEmail(input.email);
  if (!email) throw fail(400, "Add your email address.");
  const phoneNumber = inv.normalizePhone(input.phone);
  if (!phoneNumber) throw fail(400, "Add your phone number.");
  if (!Number.isInteger(input.partySize) || input.partySize < 1 || input.partySize > 10) throw fail(400, "Choose how many people are coming.");
  const creationKey = `register:${crypto.createHash("sha256").update(email).digest("hex")}`;
  await Promise.all([ensureIndexes(WorkspaceInvitation), ensureIndexes(RSVP)]);
  try {
    return await mongoose.connection.transaction(async session => {
      const event = await registrationEvent(slug, session);
      // Serialize with guest additions, imports and other registrations.
      await EventWorkspace.updateOne({ _id: event._id }, { $inc: { guestWriteRevision: 1, responseRevision: 1 } }, { session });
      const config = inv.settings(event);
      if (closed(config)) throw fail(403, "Registration has closed. Please contact the organizer.");
      if (input.partySize > config.registration.partyMax) throw fail(400, `Each registration can include up to ${config.registration.partyMax} ${config.registration.partyMax === 1 ? "person" : "people"}.`);
      if (await WorkspaceInvitation.exists({ workspaceId: event._id, $or: [{ email }, { phoneNumber, source: "registration" }] }).session(session)) throw Object.assign(fail(409, ALREADY), { code: "ALREADY_REGISTERED" });
      const left = await placesLeft(event, session);
      if (left <= 0) throw Object.assign(fail(409, "Registration is full. Please contact the organizer."), { code: "REGISTRATION_FULL" });
      if (input.partySize > left) throw Object.assign(fail(409, `Only ${left} ${left === 1 ? "place is" : "places are"} left. Reduce your party size.`), { code: "REGISTRATION_FULL" });
      // Same response ceiling as personal invitations.
      const answered = await RSVP.countDocuments({ workspaceId: event._id, currentKey: { $type: "string" } }).session(session);
      if (answered >= planFor(entitlementOf(event).tier).guests) throw Object.assign(fail(409, "Registration is full. Please contact the organizer."), { code: "REGISTRATION_FULL" });
      const values = { guestName, allowedGuests: input.partySize, category: "Guest", group: "Registered", email, phoneNumber };
      const [guest] = await WorkspaceInvitation.create([{ ...values, workspaceId: event._id, userId: event.ownerUserId, source: "registration", greeting: inv.DEFAULT_GREETING, customMessage: inv.DEFAULT_NOTE,
        slug: crypto.randomBytes(24).toString("hex"), creationKey, creationFingerprint: crypto.createHash("sha256").update(JSON.stringify(values)).digest("hex"), hasRSVPed: true }], { session });
      await RSVP.create([{ currentKey: `workspace:${guest._id}`, workspaceId: event._id, invitationId: guest._id, guestName, guestEmail: email, phone: phoneNumber, attending: "Yes", numberOfGuests: input.partySize, headcountConfirmed: true }], { session });
      return { token: guest.slug };
    }, inv.TRANSACTION);
  } catch (error) {
    if (error.code === 11000) throw Object.assign(fail(409, ALREADY), { code: "ALREADY_REGISTERED" });
    throw error;
  }
}
module.exports = { publicRegistration, register, placesLeft };
