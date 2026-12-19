// Gallery photo optimization (December 2026), used before a photo reaches media storage on both
// dashboards. The file's real contents are decoded (never trusted from its name or declared
// type); the photo is turned upright from its EXIF orientation, shrunk only when it is larger
// than any screen shows it, saved as WebP, and every piece of metadata (EXIF, GPS location,
// XMP, comments) is dropped. Transparency is kept. A WebP that is already small, clean and
// within size is stored as it came, so it is not recompressed.
const sharp = require("sharp");

// Long edge for display: sharp on retina phones and full-width desktop slideshows.
const MAX_EDGE = 2560;
// Refuse images whose decoded size could exhaust memory, and tiny or extreme shapes.
const MAX_INPUT_PIXELS = 50_000_000; // about 8660 × 5770
const MIN_EDGE = 200;
const MAX_ASPECT = 8;
// Photos: quality 82 is visually indistinguishable for photographs at display size.
const PHOTO_QUALITY = 82;
// A WebP under this size, with no metadata and within MAX_EDGE, is kept as it is.
const KEEP_WEBP_BYTES = 900 * 1024;

const FORMATS = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
const fail = (message) => Object.assign(new Error(message), { status: 400 });

async function inspect(bytes) {
  try {
    return await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).metadata();
  } catch (error) {
    if (/pixel limit/i.test(error.message)) throw fail("This photo is too large. Upload one under 50 megapixels.");
    throw fail("This file could not be read as a JPEG, PNG or WebP photo.");
  }
}

// bytes: the uploaded file. declaredType: the MIME type the client sent, checked against the
// decoded format. Returns the bytes to store plus before/after measurements.
async function optimizeGalleryPhoto(bytes, declaredType) {
  const meta = await inspect(bytes);
  const type = FORMATS[meta.format];
  if (!type) throw fail("Upload a JPEG, PNG or WebP photo.");
  if (declaredType && declaredType !== type) throw fail("The file content does not match its image type.");
  // EXIF orientations 5 to 8 swap width and height once the photo is turned upright.
  const turned = meta.orientation >= 5;
  const width = turned ? meta.height : meta.width, height = turned ? meta.width : meta.height;
  if (!width || !height || Math.min(width, height) < MIN_EDGE) throw fail(`Upload a photo at least ${MIN_EDGE} pixels on its shortest side.`);
  if (Math.max(width, height) / Math.min(width, height) > MAX_ASPECT) throw fail("This photo is too long and narrow to show well. Crop it and try again.");

  const hasMetadata = Boolean(meta.exif || meta.xmp || meta.iptc || (meta.orientation && meta.orientation !== 1) || meta.comments?.length);
  const fits = Math.max(width, height) <= MAX_EDGE;
  if (type === "image/webp" && !hasMetadata && fits && bytes.length <= KEEP_WEBP_BYTES && (meta.pages || 1) === 1) {
    return { buffer: bytes, mimeType: type, width, height, before: bytes.length, after: bytes.length, optimized: false };
  }
  // Graphics with transparency keep crisp edges and a clean alpha channel.
  const transparent = Boolean(meta.hasAlpha) && type !== "image/jpeg";
  const { data, info } = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
    .rotate()
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
    .toColourspace("srgb")
    .webp(transparent ? { quality: 90, alphaQuality: 100, effort: 3 } : { quality: PHOTO_QUALITY, effort: 3, smartSubsample: true })
    .toBuffer({ resolveWithObject: true });
  return { buffer: data, mimeType: "image/webp", width: info.width, height: info.height, before: bytes.length, after: data.length, optimized: true };
}

const toDataUri = ({ buffer, mimeType }) => `data:${mimeType};base64,${buffer.toString("base64")}`;
module.exports = { optimizeGalleryPhoto, toDataUri, MAX_EDGE, MAX_INPUT_PIXELS, MIN_EDGE, PHOTO_QUALITY };
