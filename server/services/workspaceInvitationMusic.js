const EventWorkspace = require("../models/EventWorkspace");
const { mediaStorage, prepareAudio } = require("./mediaStorage");
const { workspacePublic } = require("./eventSetup");
const { invitationsEnabled } = require("../utils/eventInvitationContracts");
const { requireFeature } = require("../utils/workspaceFeatures");
const { CURATED_SOUNDTRACKS } = require("../utils/mediaPolicy");
const { ready, settings, planSummary, fail, only } = require("./workspaceInvitations");

// Optional background music for an event invitation (December 2026), the same option the
// original wedding dashboard has: Plus and Pro. Either one of the curated public-domain
// soundtracks or the organizer's own file (MP3, M4A, OGG or WAV up to 15 MB, checked by its
// real contents and stored with a server-made key). Guests always start it themselves; the
// invitation never needs it to open, read or RSVP.
const respond = (event) => ({ event: workspacePublic(event), settings: settings(event), publicationEnabled: invitationsEnabled(), plan: planSummary(event) });
const keepEntitlement = (from, to) => { to.$locals = { ...(to.$locals || {}), entitlement: from.$locals.entitlement }; return to; };
const sameMusic = (event) => {
  const music = event.invitationSettings?.music;
  return music ? { "invitationSettings.music.url": music.url } : { "invitationSettings.music": { $exists: false } };
};
const cleanup = (storageId) => storageId && mediaStorage().destroy(storageId, { kind: "audio" }).catch((error) => console.warn("Invitation music cleanup failed:", error.message));
const titleOf = (value) => {
  if (value === undefined) return "";
  if (typeof value !== "string" || value.trim().length > 80) throw fail(400, "Keep the song title under 80 characters.");
  return value.trim();
};

async function setInvitationMusic(accountId, id, input) {
  only(input, ["soundtrack", "file", "title", "loop"]);
  const event = await ready(accountId, id);
  requireFeature(event, "music");
  if (input.loop !== undefined && typeof input.loop !== "boolean") throw fail(400, "Check the loop setting.");
  const current = event.invitationSettings?.music;
  let music;
  let stored = null;
  if (input.file !== undefined) {
    if (input.soundtrack !== undefined) throw fail(400, "Choose a soundtrack or upload a file, not both.");
    const audio = prepareAudio(input.file);
    stored = await mediaStorage().upload(audio.dataUri, { folder: `vowlink/events/${id}/music`, kind: "audio" });
    music = { source: "upload", url: stored.url, storageId: stored.storageId };
  } else if (input.soundtrack !== undefined) {
    if (!CURATED_SOUNDTRACKS.includes(input.soundtrack)) throw fail(400, "Choose one of the listed soundtracks, or upload your own file.");
    music = { source: "soundtrack", url: input.soundtrack };
  } else {
    // Only the title or loop changes.
    if (!current) throw fail(404, "Add music first.");
    music = { source: current.source, url: current.url, ...(current.storageId ? { storageId: current.storageId } : {}) };
  }
  const value = { ...music, title: input.title !== undefined ? titleOf(input.title) : (stored || input.soundtrack !== undefined ? "" : current?.title || ""),
    loop: input.loop ?? (current ? current.loop !== false : true), updatedAt: new Date() };
  const update = event.invitationSettings
    ? { $set: { "invitationSettings.music": value }, $inc: { __v: 1 } }
    : { $set: { invitationSettings: { music: value } }, $inc: { __v: 1 } };
  const updated = await EventWorkspace.findOneAndUpdate(
    { _id: id, ownerUserId: accountId, dataSource: "workspace", ...(event.invitationSettings ? sameMusic(event) : { invitationSettings: { $exists: false } }) },
    update, { returnDocument: "after", runValidators: true });
  if (!updated) {
    if (stored) await cleanup(stored.storageId);
    throw fail(409, "The music changed in another tab. Reload and try again.");
  }
  // A replaced upload is deleted; the storage key comes from our own record.
  if (current?.storageId && current.storageId !== value.storageId) await cleanup(current.storageId);
  return respond(keepEntitlement(event, updated));
}

// Removing music is always allowed, on any plan.
async function removeInvitationMusic(accountId, id) {
  const event = await ready(accountId, id);
  const music = event.invitationSettings?.music;
  if (!music) throw fail(404, "There is no music to remove.");
  const updated = await EventWorkspace.findOneAndUpdate({ _id: id, ownerUserId: accountId, dataSource: "workspace", ...sameMusic(event) },
    { $unset: { "invitationSettings.music": 1 }, $inc: { __v: 1 } }, { returnDocument: "after" });
  if (!updated) throw fail(409, "The music changed in another tab. Reload and try again.");
  await cleanup(music.storageId);
  return respond(keepEntitlement(event, updated));
}

module.exports = { setInvitationMusic, removeInvitationMusic };
