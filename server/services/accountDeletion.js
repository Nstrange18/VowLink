// Permanent erasure when an account is deleted: its guest lists, replies, photos and music,
// including those of its events. Payment records, WhatsApp opt-outs and the admin audit log
// are kept. Files are removed first, so a storage failure leaves the account in place and
// deleting again finishes the job.
const fail = (status, message) => Object.assign(new Error(message), { status });

// Older uploads are known only by their address. One is removed only when it sits in the
// wedding upload folder, not in another account's folder, and nobody else uses it.
async function olderUploadId(url, userId) {
  const User = require("../models/User");
  const match = typeof url === "string" && /^https:\/\/res\.cloudinary\.com\/([^/]+)\/(image|video)\/upload\/(?:v\d+\/)?(vowlink\/couples\/[^?#]+?)\.[a-z0-9]+$/i.exec(url);
  if (!match) return null;
  const [, cloud, type, id] = match;
  if (cloud !== process.env.CLOUDINARY_CLOUD_NAME) return null;
  const folder = id.split("/")[2];
  if (/^[0-9a-f]{24}$/i.test(folder) && folder !== String(userId)) return null;
  const shared = await User.exists({ _id: { $ne: userId }, $or: ["galleryPhotos", "couplePhotoUrl", "musicUrl", "customCardBg"].map((field) => ({ [field]: url })) });
  return shared ? null : { storageId: id, kind: type === "video" ? "audio" : "image" };
}

async function mediaOf(user, events) {
  const files = new Map();
  const add = (storageId, kind = "image") => { if (storageId) files.set(storageId, kind); };
  for (const upload of user.galleryUploads || []) add(upload.storageId);
  for (const upload of user.mediaUploads || []) add(upload.storageId, upload.kind);
  for (const generated of user.aiGeneratedImages || []) add(generated.cloudinaryPublicId);
  add(user.inviteDesign?.photo?.storageId);
  for (const url of [...(user.galleryPhotos || []), user.couplePhotoUrl, user.musicUrl, user.customCardBg]) {
    const older = await olderUploadId(url, user._id);
    if (older && !files.has(older.storageId)) add(older.storageId, older.kind);
  }
  for (const event of events) {
    for (const photo of event.gallery?.photos || []) add(photo.storageId);
    add(event.invitationSettings?.photo?.storageId);
    add(event.invitationSettings?.music?.storageId, "audio");
  }
  return files;
}

async function eraseAccount(userId) {
  // Loaded here so that routes can be imported without the database models.
  const User = require("../models/User"), EventWorkspace = require("../models/EventWorkspace");
  const Invitation = require("../models/Invitation"), RSVP = require("../models/RSVP");
  const WorkspaceInvitation = require("../models/WorkspaceInvitation");
  const { mediaStorage } = require("./mediaStorage");
  const user = await User.findById(userId).select("+galleryUploads +mediaUploads").lean();
  if (!user) throw fail(404, "User not found.");
  const owned = await EventWorkspace.find({ ownerUserId: user._id }).lean();
  // Anything under an open moderation case, or restricted by an admin, is kept as evidence.
  const cases = await require("../models/ModerationCase").find({ targetId: { $in: [user._id, ...owned.map((event) => event._id)] }, status: { $in: ["open", "in_review"] } }).select("targetType targetId").lean();
  const accountHeld = cases.some((item) => item.targetType === "account");
  const caseIds = new Set(cases.map((item) => String(item.targetId)));
  const events = accountHeld ? [] : owned.filter((event) => !event.adminRestriction?.restricted && !caseIds.has(String(event._id)));
  const eventIds = events.map((event) => event._id);

  // Stop new replies and registrations before anything is removed.
  await EventWorkspace.updateMany({ _id: { $in: eventIds }, "invitationSettings.published": true }, { $set: { "invitationSettings.published": false } });

  if (!accountHeld) {
    let failed = 0;
    for (const [storageId, kind] of await mediaOf(user, events)) {
      try { await mediaStorage().destroy(storageId, { kind }); }
      catch (error) { failed += 1; console.warn("[ACCOUNT DELETION] Could not remove a stored file:", storageId, error.message); }
    }
    if (failed) throw fail(502, "We could not remove all your photos, so your account was not deleted. Please try again.");
  }

  const invitationIds = (await Invitation.find({ userId: user._id }).select("_id").lean()).map((item) => item._id);
  await RSVP.deleteMany({ $or: [{ invitationId: { $in: invitationIds } }, { workspaceId: { $in: eventIds } }] });
  await Invitation.deleteMany({ userId: user._id });
  await WorkspaceInvitation.deleteMany({ workspaceId: { $in: eventIds } });
  await require("../models/WorkspaceTable").deleteMany({ workspaceId: { $in: eventIds } });
  await require("../models/Table").deleteMany({ userId: user._id });
  await require("../models/WhatsAppReminder").deleteMany({ userId: user._id });
  await require("../models/Notification").deleteMany({ userId: user._id });
  await require("../models/Inquiry").deleteMany({ user: user._id });

  // Send records stay because they account for paid credits; guest names are removed.
  await require("../models/WhatsAppSendLedger").updateMany({ userId: user._id }, { $set: { "metadata.guestName": "", phoneLast4: "" } });
  await require("../models/WhatsAppEventSend").updateMany({ userId: user._id, workspaceId: { $in: eventIds } }, { $set: { guestName: "", phoneLast4: "" } });
  // Online gifts: the payout account (bank, account name, last digits) goes. Gift records stay
  // because they account for money Paystack moved; the guest's name, email and message go.
  // Those fields are immutable in the model, so the clean-up writes to the collection directly.
  await require("../models/PayoutAccount").deleteMany({ userId: user._id });
  await require("../models/GiftPayment").collection.updateMany({ ownerUserId: user._id }, { $set: { guestName: "Deleted account", guestEmail: "deleted@invalid", message: "" } });

  // The original wedding's copy of the account goes. Other events stay only as an empty
  // shell that the payment records point to.
  await EventWorkspace.deleteMany({ _id: { $in: eventIds }, dataSource: "legacy_user" });
  const now = new Date();
  await EventWorkspace.updateMany({ _id: { $in: eventIds }, dataSource: "workspace" }, {
    $unset: { gallery: 1, gifts: 1, checkInPinHash: 1, checkInPinUpdatedAt: 1, "invitationSettings.photo": 1, "invitationSettings.music": 1, "invitationSettings.registration": 1 },
    $set: { "lifecycle.guestDataClearedAt": now, "lifecycle.mediaClearedAt": now },
  });
  await User.findByIdAndDelete(user._id);
  return { invitations: invitationIds.length, events: eventIds.length, held: owned.length - eventIds.length };
}

module.exports = { eraseAccount };
