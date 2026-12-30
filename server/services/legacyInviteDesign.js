// Library designs for the original wedding dashboard. A couple can keep their original card
// (no inviteDesign) or choose any of the 40 shared designs, including "Your own artwork".
// Choosing is the couple's own consent to change what their guests see; nothing here ever
// sets a design on an account that has not asked for one.
const User = require("../models/User");
const { mediaStorage, prepareImage } = require("./mediaStorage");
const { INVITATION_TEMPLATES, INVITATION_OPENINGS } = require("../utils/eventInvitationContracts");

const ORIGINAL = "__original__";
const FONTS = ["classic", "modern", "editorial", "script", "signature"];
const fail = (status, message) => Object.assign(new Error(message), { status });
const publicDesign = (design) => {
  if (!design?.template) return null;
  const plain = typeof design.toObject === "function" ? design.toObject() : design;
  const { photo, ...rest } = plain;
  // "__original__" keeps an uploaded picture while the couple stays on their original card.
  return { ...rest, template: rest.template === ORIGINAL ? null : rest.template, ...(photo?.url ? { photo: { url: photo.url } } : {}) };
};
const cleanup = (storageId) => storageId && mediaStorage().destroy(storageId).catch((error) => console.warn("Invitation design photo cleanup failed:", error.message));

async function account(accountId) {
  const user = await User.findById(accountId);
  if (!user || user.accountMode === "events") throw fail(404, "Original wedding dashboard not found.");
  return user;
}

async function getDesign(accountId) {
  return { design: publicDesign((await account(accountId)).inviteDesign) };
}

// design: null returns the couple to their original card; the photo is kept for later.
async function saveDesign(accountId, input) {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some((key) => key !== "design")) throw fail(400, "Check the invitation design.");
  const user = await account(accountId);
  const { design } = input;
  if (design === null) {
    if (user.inviteDesign?.photo) user.inviteDesign = { ...user.inviteDesign.toObject(), template: ORIGINAL };
    else user.inviteDesign = undefined;
  } else {
    if (!design || typeof design !== "object" || Array.isArray(design) || Object.keys(design).some((key) => !["template", "accent", "font", "tone", "opening"].includes(key))) throw fail(400, "Check the invitation design.");
    const { template, accent, font = "signature", tone = "light", opening = "classic" } = design;
    if (!INVITATION_TEMPLATES.includes(template) || typeof accent !== "string" || !/^#[0-9a-f]{6}$/i.test(accent) ||
        !FONTS.includes(font) || !["light", "dark"].includes(tone) || !INVITATION_OPENINGS.includes(opening)) throw fail(400, "Check the invitation design.");
    if (template === "artwork" && !user.inviteDesign?.photo) throw fail(400, "Upload your artwork before choosing it.");
    user.inviteDesign = { template, accent, font, tone, opening, ...(user.inviteDesign?.photo ? { photo: user.inviteDesign.photo.toObject() } : {}), updatedAt: new Date() };
  }
  await user.save();
  return { design: publicDesign(user.inviteDesign) };
}

async function setPhoto(accountId, input) {
  if (!input || typeof input !== "object" || Object.keys(input).some((key) => key !== "image")) throw fail(400, "Check the image.");
  const user = await account(accountId);
  // Checked by decoding, then optimized with the artwork profile (it may carry fine lettering).
  const image = await prepareImage(input.image, "artwork");
  const previous = user.inviteDesign?.photo?.storageId;
  const stored = await mediaStorage().upload(image.dataUri, { folder: `vowlink/couples/${user._id}/invitation` });
  const photo = { url: stored.url, storageId: stored.storageId, updatedAt: new Date() };
  // Only the photo is stored; a couple still on the original card keeps it until they choose.
  const updated = await User.findOneAndUpdate({ _id: user._id, ...(previous ? { "inviteDesign.photo.storageId": previous } : { "inviteDesign.photo": { $exists: false } }) },
    user.inviteDesign ? { $set: { "inviteDesign.photo": photo } } : { $set: { inviteDesign: { template: ORIGINAL, accent: "#96702e", photo } } },
    { returnDocument: "after", runValidators: true });
  if (!updated) { await cleanup(stored.storageId); throw fail(409, "The picture changed in another tab. Reload and try again."); }
  await cleanup(previous);
  return { design: publicDesign(updated.inviteDesign), photo: { url: photo.url } };
}

async function removePhoto(accountId) {
  const user = await account(accountId);
  const photo = user.inviteDesign?.photo;
  if (!photo) throw fail(404, "There is no picture to remove.");
  if (user.inviteDesign.template === "artwork") throw fail(409, "Choose another design before removing your artwork.");
  const updated = await User.findOneAndUpdate({ _id: user._id, "inviteDesign.photo.storageId": photo.storageId },
    user.inviteDesign.template === ORIGINAL ? { $unset: { inviteDesign: 1 } } : { $unset: { "inviteDesign.photo": 1 } }, { returnDocument: "after" });
  if (!updated) throw fail(409, "The picture changed in another tab. Reload and try again.");
  await cleanup(photo.storageId);
  return { design: publicDesign(updated.inviteDesign) };
}

module.exports = { getDesign, saveDesign, setPhoto, removePhoto, publicDesign };
