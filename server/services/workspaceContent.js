const mongoose = require("mongoose");
const EventWorkspace = require("../models/EventWorkspace");
const WorkspaceInvitation = require("../models/WorkspaceInvitation");
const RSVP = require("../models/RSVP");
const { parseSchedule, parseGifts, scheduleForOrganizer, schedulePublic, GALLERY_LAYOUTS, GALLERY_TEXT, galleryHeading } = require("../utils/eventContent");
const { parseEventFaq, publicWeddingSite } = require("../utils/weddingSite");
const { featureMap, requireFeature, galleryLimit } = require("../utils/workspaceFeatures");
// Updated documents returned by atomic writes keep the entitlement already loaded.
const keepEntitlement = (from, to) => { if (to) to.$locals = { ...(to.$locals || {}), entitlement: from.$locals.entitlement }; return to; };
const { mediaStorage, prepareGalleryPhoto } = require("./mediaStorage");
const { workspacePublic } = require("./eventSetup");

const { noteHasAccountNumber, guestNote, NOTE_ACCOUNT_MESSAGE } = require("../utils/giftNote");
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const only = (body, allowed) => {
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => !allowed.includes(key))) throw fail(400, "Unexpected request fields.");
};
const revision = (value) => { if (!Number.isSafeInteger(value) || value < 0) throw fail(400, "A valid revision is required."); };
const WISH_WALL_LIMIT = 100;

// Lazy require: workspaceInvitations also depends on this module for public payloads.
const ready = (accountId, id) => require("./workspaceInvitations").ready(accountId, id);
const currentResponses = (id, session) => require("./workspaceInvitations").currentResponses(id, session);

// Section settings as guests and the organizer see them, with the event type's default heading.
const gallerySettings = (event) => ({ visible: event.gallery?.hidden !== true, heading: event.gallery?.heading || "", subheading: event.gallery?.subheading || "",
  layout: event.gallery?.layout || "slideshow", defaultHeading: galleryHeading(event.type) });
function contentView(event) {
  const photos = (event.gallery?.photos || []).map((photo) => ({ id: String(photo._id), url: photo.url, caption: photo.caption || "", addedAt: photo.addedAt }));
  return {
    schedule: scheduleForOrganizer(event.schedule || []),
    faq: { enabled: Boolean(event.faq?.enabled), items: (event.faq?.items || []).map(({ question, answer }) => ({ question, answer })) },
    wishes: { enabled: Boolean(event.wishes?.enabled), requireApproval: event.wishes?.requireApproval !== false },
    gallery: { photos, maxPhotos: galleryLimit(event), ...gallerySettings(event) },
    gifts: { enabled: Boolean(event.gifts?.enabled), online: Boolean(event.gifts?.online), note: event.gifts?.note || "", bankName: event.gifts?.bankName || "", accountName: event.gifts?.accountName || "", accountNumber: event.gifts?.accountNumber || "" },
    features: featureMap(event),
  };
}
const response = (event) => ({ event: workspacePublic(event), content: contentView(event) });
async function saveRevisioned(event, expected) {
  if (event.__v !== expected) throw fail(409, "This event changed in another tab. Reload before saving.");
  try { await event.save(); }
  catch (error) { if (error.name === "VersionError") throw fail(409, "This event changed in another tab. Reload before saving."); throw error; }
  return response(event);
}

async function getContent(accountId, id) { return response(await ready(accountId, id)); }
async function saveSchedule(accountId, id, input) {
  only(input, ["revision", "items"]); revision(input.revision);
  const items = parseSchedule(input.items);
  const event = await ready(accountId, id);
  requireFeature(event, "schedule");
  event.schedule = items;
  return saveRevisioned(event, input.revision);
}
async function saveFaq(accountId, id, input) {
  only(input, ["revision", "enabled", "items"]); revision(input.revision);
  const faq = parseEventFaq({ enabled: input.enabled, items: input.items });
  const event = await ready(accountId, id);
  requireFeature(event, "faq");
  event.faq = faq;
  return saveRevisioned(event, input.revision);
}
async function saveGifts(accountId, id, input) {
  only(input, ["revision", "enabled", "note", "bankName", "accountName", "accountNumber"]); revision(input.revision);
  const { revision: _revision, ...values } = input;
  const event = await ready(accountId, id);
  const online = Boolean(event.gifts?.online);
  const gifts = parseGifts(values, { online });
  if (online && noteHasAccountNumber(gifts.note)) throw fail(400, NOTE_ACCOUNT_MESSAGE, "GIFT_NOTE_ACCOUNT_NUMBER");
  requireFeature(event, "gifts");
  // The online switch is kept; it changes only through its own route.
  event.gifts = { ...gifts, ...(online ? { online } : {}) };
  return saveRevisioned(event, input.revision);
}
async function saveWishSettings(accountId, id, input) {
  only(input, ["revision", "enabled", "requireApproval"]); revision(input.revision);
  if (typeof input.enabled !== "boolean" || typeof input.requireApproval !== "boolean") throw fail(400, "Check the wish wall settings.");
  const event = await ready(accountId, id);
  requireFeature(event, "wishes");
  event.wishes = { enabled: input.enabled, requireApproval: input.requireApproval };
  return saveRevisioned(event, input.revision);
}

// Current responses of active (unrevoked) guests that include a message.
async function wishRecords(id) {
  const [guests, responses] = await Promise.all([
    WorkspaceInvitation.find({ workspaceId: id, revokedAt: null }).select("guestName").lean(),
    currentResponses(id),
  ]);
  const names = new Map(guests.map((guest) => [String(guest._id), guest.guestName]));
  return responses.filter((item) => names.has(String(item.invitationId)) && item.message)
    // Display the organizer's guest name, never the self-typed RSVP name, so a
    // capability holder cannot post under someone else's identity.
    .map((item) => ({ item, guestName: names.get(String(item.invitationId)) }));
}
async function listWishes(accountId, id) {
  const event = await ready(accountId, id);
  requireFeature(event, "wishes");
  const records = await wishRecords(id);
  return { settings: contentView(event).wishes, wishes: records.map(({ item, guestName }) => ({ id: String(item._id), guestName, message: item.message,
    attending: item.attending, status: item.wishStatus || "pending", updatedAt: item.updatedAt })) };
}
async function moderateWish(accountId, id, wishId, input) {
  only(input, ["status"]);
  if (!["approved", "hidden", "pending", "removed"].includes(input.status)) throw fail(400, "Choose approve, hide or remove.");
  const event = await ready(accountId, id);
  requireFeature(event, "wishes");
  if (!mongoose.isValidObjectId(wishId)) throw fail(404, "Wish not found.");
  const record = (await wishRecords(id)).find(({ item }) => String(item._id) === String(wishId));
  if (!record) throw fail(404, "Wish not found.");
  // Conditional on the same message: a guest edit in between resets moderation.
  const updated = await RSVP.findOneAndUpdate({ _id: wishId, workspaceId: id, message: record.item.message }, { $set: { wishStatus: input.status } }, { returnDocument: "after" });
  if (!updated) throw fail(409, "This wish changed. Reload and review it again.");
  return { id: String(updated._id), status: updated.wishStatus };
}
async function publicWishes(event) {
  if (!event.wishes?.enabled) return null;
  const approvalRequired = event.wishes.requireApproval !== false;
  const records = await wishRecords(event._id);
  return records.filter(({ item }) => approvalRequired ? item.wishStatus === "approved" : !["hidden", "removed"].includes(item.wishStatus))
    .slice(0, WISH_WALL_LIMIT).map(({ item, guestName }) => ({ guestName, message: item.message, createdAt: item.updatedAt }));
}
// Bank details are guest-facing gift instructions the organizer chose to publish. With online
// gifts live, guests give through checkout and the account number is not shown (owner decision,
// 21 December 2026).
async function publicGifts(event) {
  if (!event.gifts?.enabled) return null;
  const gifts = require("./giftPayments");
  if (await gifts.eventOnline(event)) return { note: guestNote(event.gifts.note, true), online: gifts.guestOffer() };
  if (!event.gifts.note && !event.gifts.accountNumber) return null; // online gifts only, and they are not available now
  return { note: event.gifts.note || "", ...(event.gifts.accountNumber ? { bankName: event.gifts.bankName, accountName: event.gifts.accountName, accountNumber: event.gifts.accountNumber } : {}) };
}
// Guest-facing content. Only explicit, allowlisted fields; no IDs or storage keys.
async function publicContent(event) {
  const features = featureMap(event);
  const faq = publicWeddingSite({ faq: event.faq })?.faq;
  return {
    schedule: schedulePublic(event.schedule || []),
    faq: faq ? { items: faq.items } : null,
    gallery: features.gallery.available && event.gallery?.hidden !== true && event.gallery?.photos?.length ? event.gallery.photos.map((photo) => ({ url: photo.url, caption: photo.caption || "" })) : [],
    gallerySection: (({ heading, subheading, layout, defaultHeading }) => ({ heading: heading || defaultHeading, subheading, layout }))(gallerySettings(event)),
    wishes: await publicWishes(event),
    gifts: await publicGifts(event),
  };
}

async function addPhoto(accountId, id, input) {
  only(input, ["image"]);
  const event = await ready(accountId, id);
  requireFeature(event, "gallery");
  const limit = galleryLimit(event);
  if ((event.gallery?.photos || []).length >= limit) throw fail(409, `This plan includes ${limit} gallery photos. Remove one first.`);
  // Checked by decoding and optimized only after ownership, plan and capacity pass.
  const image = await prepareGalleryPhoto(input.image);
  const stored = await mediaStorage().upload(image.dataUri, { folder: `vowlink/events/${id}` });
  // Atomic capacity check so parallel uploads cannot exceed the limit.
  const updated = await EventWorkspace.findOneAndUpdate(
    { _id: id, ownerUserId: accountId, dataSource: "workspace", [`gallery.photos.${limit - 1}`]: { $exists: false } },
    { $push: { "gallery.photos": { url: stored.url, storageId: stored.storageId, addedAt: new Date() } }, $inc: { __v: 1 } },
    { returnDocument: "after", runValidators: true },
  );
  if (!updated) {
    await mediaStorage().destroy(stored.storageId).catch(() => {});
    throw fail(409, `This plan includes ${limit} gallery photos. Remove one first.`);
  }
  return response(keepEntitlement(event, updated));
}
async function removePhoto(accountId, id, photoId) {
  const event = await ready(accountId, id);
  requireFeature(event, "gallery");
  const photo = mongoose.isValidObjectId(photoId) && event.gallery?.photos?.find((item) => String(item._id) === String(photoId));
  if (!photo) throw fail(404, "Photo not found.");
  const updated = await EventWorkspace.findOneAndUpdate({ _id: id, ownerUserId: accountId, dataSource: "workspace" },
    { $pull: { "gallery.photos": { _id: photo._id } }, $inc: { __v: 1 } }, { returnDocument: "after" });
  // The storage key came from our own upload record, never from the request.
  await mediaStorage().destroy(photo.storageId).catch((error) => console.warn("Event gallery storage cleanup failed:", error.message));
  return response(keepEntitlement(event, updated));
}

// Section settings, photo order and captions in one revisioned save. The order must name
// every current photo exactly once, so a stale tab cannot drop or duplicate one.
async function saveGallery(accountId, id, input) {
  only(input, ["revision", "visible", "heading", "subheading", "layout", "order", "captions"]); revision(input.revision);
  const event = await ready(accountId, id);
  requireFeature(event, "gallery");
  const text = (value, field) => {
    if (value === undefined) return undefined;
    if (typeof value !== "string" || value.trim().length > GALLERY_TEXT[field]) throw fail(400, `Keep the ${field} under ${GALLERY_TEXT[field]} characters.`);
    return value.trim();
  };
  const photos = event.gallery?.photos || [];
  const byId = new Map(photos.map((photo) => [String(photo._id), photo]));
  let ordered = photos;
  if (input.order !== undefined) {
    if (!Array.isArray(input.order) || input.order.length !== photos.length || new Set(input.order).size !== photos.length || input.order.some((photoId) => !byId.has(String(photoId)))) throw fail(409, "The gallery changed in another tab. Reload before saving.");
    ordered = input.order.map((photoId) => byId.get(String(photoId)));
  }
  if (input.captions !== undefined) {
    if (!input.captions || typeof input.captions !== "object" || Array.isArray(input.captions)) throw fail(400, "Check the captions.");
    for (const [photoId, caption] of Object.entries(input.captions)) {
      if (!byId.has(photoId)) throw fail(409, "The gallery changed in another tab. Reload before saving.");
      byId.get(photoId).caption = text(caption, "caption");
    }
  }
  if (input.visible !== undefined && typeof input.visible !== "boolean") throw fail(400, "Choose whether guests see the gallery.");
  if (input.layout !== undefined && !GALLERY_LAYOUTS.includes(input.layout)) throw fail(400, "Choose slideshow, grid or masonry.");
  const settings = { heading: text(input.heading, "heading"), subheading: text(input.subheading, "subheading") };
  event.gallery = {
    photos: ordered.map((photo) => photo.toObject()),
    ...(input.visible === false || (input.visible === undefined && event.gallery?.hidden) ? { hidden: true } : {}),
    ...((settings.heading ?? event.gallery?.heading) ? { heading: settings.heading ?? event.gallery.heading } : {}),
    ...((settings.subheading ?? event.gallery?.subheading) ? { subheading: settings.subheading ?? event.gallery.subheading } : {}),
    ...((input.layout ?? event.gallery?.layout) ? { layout: input.layout ?? event.gallery.layout } : {}),
  };
  return saveRevisioned(event, input.revision);
}
// Replacing a photo keeps its place and caption; the old file is removed afterwards.
async function replacePhoto(accountId, id, photoId, input) {
  only(input, ["image"]);
  const event = await ready(accountId, id);
  requireFeature(event, "gallery");
  const photo = mongoose.isValidObjectId(photoId) && event.gallery?.photos?.find((item) => String(item._id) === String(photoId));
  if (!photo) throw fail(404, "Photo not found.");
  const image = await prepareGalleryPhoto(input.image);
  const stored = await mediaStorage().upload(image.dataUri, { folder: `vowlink/events/${id}` });
  const updated = await EventWorkspace.findOneAndUpdate(
    { _id: id, ownerUserId: accountId, dataSource: "workspace", "gallery.photos._id": photo._id, "gallery.photos.storageId": photo.storageId },
    { $set: { "gallery.photos.$[item].url": stored.url, "gallery.photos.$[item].storageId": stored.storageId }, $inc: { __v: 1 } },
    { arrayFilters: [{ "item._id": photo._id, "item.storageId": photo.storageId }], returnDocument: "after", runValidators: true },
  );
  if (!updated) { await mediaStorage().destroy(stored.storageId).catch(() => {}); throw fail(409, "The gallery changed in another tab. Reload before saving."); }
  await mediaStorage().destroy(photo.storageId).catch((error) => console.warn("Event gallery storage cleanup failed:", error.message));
  return response(keepEntitlement(event, updated));
}

module.exports = { contentView, getContent, saveSchedule, saveFaq, saveGifts, saveWishSettings, listWishes, moderateWish, publicContent, addPhoto, removePhoto, saveGallery, replacePhoto };
