// Event gallery storage. Reuses the existing Cloudinary account/configuration
// (CLOUDINARY_* variables already used by settings uploads); no new provider.
// Tests and synthetic QA replace the adapter so nothing leaves the machine.
let adapter = null;
function cloudinaryAdapter() {
  const cloudinary = require("cloudinary").v2;
  cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });
  return {
    // Only ever called with a data URI we built from checked bytes, never a URL: Cloudinary
    // would otherwise fetch remote addresses on our behalf. Audio is Cloudinary's "video" type.
    async upload(dataUri, { folder, kind = "image" }) {
      if (!dataUri.startsWith("data:")) throw new Error("Media storage accepts checked file contents only.");
      const result = await cloudinary.uploader.upload(dataUri, { folder, resource_type: kind === "audio" ? "video" : "image", use_filename: false, unique_filename: true, overwrite: false });
      return { url: result.secure_url, storageId: result.public_id };
    },
    async destroy(storageId, { kind = "image" } = {}) { await cloudinary.uploader.destroy(storageId, { resource_type: kind === "audio" ? "video" : "image" }); },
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
// Invitation images (couple portrait, card background, cover photo, own artwork): the same
// decoding checks, then the photo or artwork optimization profile (imageOptimizer.js).
const INVITATION_IMAGE_LIMIT_BYTES = 12 * 1024 * 1024;
async function prepareImage(value, profile) {
  const upload = parseImageUpload(value, INVITATION_IMAGE_LIMIT_BYTES);
  const { optimizeImage, toDataUri } = require("./imageOptimizer");
  const result = await optimizeImage(upload.bytes, upload.mimeType, profile);
  return { dataUri: result.optimized ? toDataUri(result) : upload.dataUri, mimeType: result.mimeType, before: result.before, after: result.after, width: result.width, height: result.height, optimized: result.optimized };
}

// Background music: MP3, M4A/AAC, OGG/Opus or WAV, checked by its real signature, up to 15 MB.
const AUDIO_LIMIT_BYTES = 15 * 1024 * 1024;
const AUDIO_TYPES = {
  "audio/mpeg": (b) => b.subarray(0, 3).toString("latin1") === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0),
  "audio/mp4": (b) => b.subarray(4, 8).toString("latin1") === "ftyp" && /^(M4A |M4B |mp42|isom|iso2|mp41|dash)$/.test(b.subarray(8, 12).toString("latin1")),
  "audio/ogg": (b) => b.subarray(0, 4).toString("latin1") === "OggS",
  "audio/wav": (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WAVE",
};
const AUDIO_ALIASES = { "audio/mp3": "audio/mpeg", "audio/x-m4a": "audio/mp4", "audio/m4a": "audio/mp4", "audio/aac": "audio/mp4", "audio/x-wav": "audio/wav", "audio/wave": "audio/wav", "audio/vnd.wave": "audio/wav", "audio/opus": "audio/ogg" };
function prepareAudio(value) {
  const fail = (message) => Object.assign(new Error(message), { status: 400 });
  const label = "Upload an MP3, M4A, OGG or WAV audio file up to 15 MB.";
  const match = typeof value === "string" && value.length < AUDIO_LIMIT_BYTES * 1.4 && /^data:(audio\/[a-z0-9.+-]+)(?:;[a-z0-9=.-]+)*;base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value);
  if (!match) throw fail(label);
  const declared = AUDIO_ALIASES[match[1].toLowerCase()] || match[1].toLowerCase();
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > AUDIO_LIMIT_BYTES) throw fail(label);
  // The real format decides; the declared type only has to be an audio type we accept.
  const actual = Object.keys(AUDIO_TYPES).find((type) => AUDIO_TYPES[type](bytes));
  if (!actual || !AUDIO_TYPES[declared]) throw fail("The file content is not a supported audio file.");
  return { dataUri: `data:${actual};base64,${match[2]}`, mimeType: actual, size: bytes.length };
}

module.exports = { mediaStorage, setMediaStorage, parseImageUpload, prepareGalleryPhoto, prepareImage, prepareAudio, IMAGE_LIMIT_BYTES, GALLERY_LIMIT_BYTES, INVITATION_IMAGE_LIMIT_BYTES, AUDIO_LIMIT_BYTES };
