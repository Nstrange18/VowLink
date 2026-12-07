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
// Accept only JPEG/PNG/WebP data URIs up to 5 MB whose bytes match the declared type.
function parseImageUpload(value) {
  const fail = (message) => Object.assign(new Error(message), { status: 400 });
  const match = typeof value === "string" && value.length < IMAGE_LIMIT_BYTES * 1.4 && /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw fail("Upload a JPEG, PNG or WebP image up to 5 MB.");
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > IMAGE_LIMIT_BYTES) throw fail("Upload a JPEG, PNG or WebP image up to 5 MB.");
  if (!SIGNATURES[match[1]](bytes)) throw fail("The file content does not match a JPEG, PNG or WebP image.");
  return { dataUri: value, mimeType: match[1], size: bytes.length };
}
module.exports = { mediaStorage, setMediaStorage, parseImageUpload, IMAGE_LIMIT_BYTES };
