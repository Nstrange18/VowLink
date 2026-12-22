const mongoose = require("mongoose");
const WorkspaceInvitation = require("../models/WorkspaceInvitation");
const RSVP = require("../models/RSVP");
const { requireFeature } = require("../utils/workspaceFeatures");
const { invitationsEnabled } = require("../utils/eventInvitationContracts");

// Manual WhatsApp sharing for event guests. The organizer's own WhatsApp opens
// with a prepared message; VowLink sends nothing, uses no Cloud API credit and
// cannot see delivery. The server records each share so reminders respect the
// same 24-hour cooldown as legacy reminders and duplicates are refused.
const fail = (status, message) => Object.assign(new Error(message), { status });
const REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const INVITATION_REPEAT_MS = 2 * 60 * 1000;
const ready = (accountId, id) => require("./workspaceInvitations").ready(accountId, id);

async function recordShare(accountId, id, guestId, input) {
  if (!input || typeof input !== "object" || Object.keys(input).some((key) => key !== "kind") || !["invitation", "reminder"].includes(input.kind)) throw fail(400, "Choose an invitation or a reminder.");
  const event = await ready(accountId, id);
  requireFeature(event, "whatsappManual");
  if (!event.invitationSettings?.published || !invitationsEnabled()) throw fail(409, "Publish this event's invitation before sharing guest links.");
  if (!mongoose.isValidObjectId(guestId)) throw fail(404, "Guest not found.");
  const guest = await WorkspaceInvitation.findOne({ _id: guestId, workspaceId: id, userId: accountId, revokedAt: null });
  if (!guest) throw fail(404, "Guest not found.");
  const now = new Date();
  if (input.kind === "reminder") {
    if (await RSVP.exists({ workspaceId: id, invitationId: guest._id })) throw fail(409, "This guest has already responded.");
    const deadline = event.shared?.rsvpDeadline;
    if (deadline && deadline <= now) throw fail(409, "The RSVP deadline has passed. Update it before reminding guests.");
  }
  // Atomic cooldown: a second click (or tab) inside 24 hours matches nothing.
  const field = input.kind === "reminder" ? "reminderAt" : "invitationAt";
  const filter = { _id: guest._id, revokedAt: null };
  // Invitations get a short double-click guard; reminders the 24-hour cooldown.
  const window = input.kind === "reminder" ? REMINDER_COOLDOWN_MS : INVITATION_REPEAT_MS;
  filter.$or = [{ [`whatsappShares.${field}`]: { $exists: false } }, { [`whatsappShares.${field}`]: { $lte: new Date(now - window) } }];
  const updated = await WorkspaceInvitation.findOneAndUpdate(filter,
    { $set: { [`whatsappShares.${field}`]: now }, $inc: { [`whatsappShares.${input.kind}Count`]: 1 } }, { returnDocument: "after" });
  if (!updated) throw fail(409, input.kind === "reminder" ? "A reminder was already shared with this guest in the last 24 hours." : "This invitation was just shared. Wait a couple of minutes before sharing it again.");
  return { kind: input.kind, sharedAt: now, phoneNumber: updated.phoneNumber || "", token: updated.slug, guestName: updated.guestName,
    rsvpDeadline: event.shared?.rsvpDeadline || null, eventTitle: event.shared.title };
}
module.exports = { recordShare, REMINDER_COOLDOWN_MS };
