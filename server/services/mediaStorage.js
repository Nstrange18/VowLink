// Event gallery storage. Reuses the existing Cloudinary account/configuration
// (CLOUDINARY_* variables already used by settings uploads); no new provider.
// Tests and synthetic QA replace the adapter so nothing leaves the machine.
let adapter = null;
function cloudinaryAdapter() {
  const cloudinary = require("cloudinary").v2;
  cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });
  return {
    async upload(dataUri, { folder }) {
      const result = await cloudinary.uploader.upload(dataUri, { folder, resource_type: "image" });
      return { url: result.secure_url, storageId: result.public_id };
    },
    async destroy(storageId) { await cloudinary.uploader.destroy(storageId, { resource_type: "image" }); },
  };
}
const mediaStorage = () => adapter || (adapter = cloudinaryAdapter());
const setMediaStorage = (replacement) => { adapter = replacement; };

const IMAGE_LIMIT_BYTES = 5 * 1024 * 1024;
const SIGNATURES = {
  "image/jpeg": (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  "image/png": (bytes) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/webp": (bytes) => bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP",
};
// Gallery photos are optimized on the server, so a phone photo can arrive at full size.
const GALLERY_LIMIT_BYTES = 12 * 1024 * 1024;
// Accept only JPEG/PNG/WebP data URIs up to the limit whose bytes match the declared type.
function parseImageUpload(value, limit = IMAGE_LIMIT_BYTES) {
  const fail = (message) => Object.assign(new Error(message), { status: 400 });
  const label = `Upload a JPEG, PNG or WebP image up to ${Math.round(limit / 1024 / 1024)} MB.`;
  const match = typeof value === "string" && value.length < limit * 1.4 && /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw fail(label);
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > limit) throw fail(label);
  if (!SIGNATURES[match[1]](bytes)) throw fail("The file content does not match a JPEG, PNG or WebP image.");
  return { dataUri: value, mimeType: match[1], size: bytes.length, bytes };
}
// A gallery photo, checked by decoding it and optimized (imageOptimizer.js), ready to store.
async function prepareGalleryPhoto(value) {
  const upload = parseImageUpload(value, GALLERY_LIMIT_BYTES);
  const { optimizeGalleryPhoto, toDataUri } = require("./imageOptimizer");
  const result = await optimizeGalleryPhoto(upload.bytes, upload.mimeType);
  return { dataUri: result.optimized ? toDataUri(result) : upload.dataUri, mimeType: result.mimeType, before: result.before, after: result.after, width: result.width, height: result.height, optimized: result.optimized };
}
module.exports = { mediaStorage, setMediaStorage, parseImageUpload, prepareGalleryPhoto, IMAGE_LIMIT_BYTES, GALLERY_LIMIT_BYTES };
