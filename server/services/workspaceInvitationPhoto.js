const EventWorkspace = require("../models/EventWorkspace");
const { mediaStorage, prepareImage } = require("./mediaStorage");
const { workspacePublic } = require("./eventSetup");
const { invitationsEnabled } = require("../utils/eventInvitationContracts");
const { ready, settings, planSummary, fail, only } = require("./workspaceInvitations");

// One organizer photo or artwork per invitation. It reuses the gallery's media
// storage and upload checks (JPEG/PNG/WebP, 5 MB, bytes must match the type).
// Every plan can use it, including free preparation, so the design can be
// finished before paying. Only the event owner can change it.
const respond = (event) => ({ event: workspacePublic(event), settings: settings(event), publicationEnabled: invitationsEnabled(), plan: planSummary(event) });
const keepEntitlement = (from, to) => { to.$locals = { ...(to.$locals || {}), entitlement: from.$locals.entitlement }; return to; };
// Matches the photo the request was based on, so two replacements in parallel
// cannot both win and leave an orphaned file.
const samePhoto = (event) => {
  const storageId = event.invitationSettings?.photo?.storageId;
  return storageId ? { "invitationSettings.photo.storageId": storageId } : { "invitationSettings.photo": { $exists: false } };
};
const cleanup = (storageId) => mediaStorage().destroy(storageId).catch((error) => console.warn("Invitation photo storage cleanup failed:", error.message));

async function setInvitationPhoto(accountId, id, input) {
  only(input, ["image"]);
  const event = await ready(accountId, id);
  // Checked by decoding, then optimized with the artwork profile (it may carry fine lettering).
  const image = await prepareImage(input.image, "artwork");
  const previous = event.invitationSettings?.photo?.storageId;
  const stored = await mediaStorage().upload(image.dataUri, { folder: `vowlink/events/${id}/invitation` });
  const update = event.invitationSettings
    ? { $set: { "invitationSettings.photo": { url: stored.url, storageId: stored.storageId, updatedAt: new Date() } }, $inc: { __v: 1 } }
    // First design save has not happened yet: store defaults alongside the photo.
    : { $set: { invitationSettings: { photo: { url: stored.url, storageId: stored.storageId, updatedAt: new Date() } } }, $inc: { __v: 1 } };
  const updated = await EventWorkspace.findOneAndUpdate(
    { _id: id, ownerUserId: accountId, dataSource: "workspace", ...(event.invitationSettings ? samePhoto(event) : { invitationSettings: { $exists: false } }) },
    update, { returnDocument: "after", runValidators: true });
  if (!updated) {
    await cleanup(stored.storageId);
    throw fail(409, "The invitation photo changed in another tab. Reload and try again.");
  }
  if (previous) await cleanup(previous);
  return respond(keepEntitlement(event, updated));
}

async function removeInvitationPhoto(accountId, id) {
  const event = await ready(accountId, id);
  const photo = event.invitationSettings?.photo;
  if (!photo) throw fail(404, "There is no invitation photo to remove.");
  const updated = await EventWorkspace.findOneAndUpdate({ _id: id, ownerUserId: accountId, dataSource: "workspace", ...samePhoto(event) },
    { $unset: { "invitationSettings.photo": 1 }, $inc: { __v: 1 } }, { returnDocument: "after" });
  if (!updated) throw fail(409, "The invitation photo changed in another tab. Reload and try again.");
  // The storage key comes from our own record, never from the request.
  await cleanup(photo.storageId);
  return respond(keepEntitlement(event, updated));
}

module.exports = { setInvitationPhoto, removeInvitationPhoto };
