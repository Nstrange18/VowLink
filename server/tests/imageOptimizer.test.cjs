// Gallery photo optimization: real images are decoded, turned upright, resized, converted to
// WebP and stripped of metadata; transparency survives; clean small WebPs are kept as they are.
const sharp = require("sharp");
const { optimizeGalleryPhoto, MAX_EDGE } = require("../services/imageOptimizer");
const { prepareGalleryPhoto, parseImageUpload, GALLERY_LIMIT_BYTES } = require("../services/mediaStorage");

const photo = (width, height, extra = {}) => sharp({ create: { width, height, channels: 3, background: { r: 180, g: 120, b: 60 } } }).jpeg({ quality: 95 })
  .withExif({ IFD0: { Make: "SyntheticPhone" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "6/1 27/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "3/1 23/1 0/1" } })
  .withMetadata(extra).toBuffer();

// Encoding full-size photos takes a few seconds on a busy machine.
jest.setTimeout(30000);

describe("gallery photo optimization", () => {
  test("a large phone photo becomes a WebP within the display size, upright and without location data", async () => {
    const input = await photo(4032, 3024, { orientation: 6 });
    expect((await sharp(input).metadata()).exif).toBeTruthy();
    const result = await optimizeGalleryPhoto(input, "image/jpeg");
    const meta = await sharp(result.buffer).metadata();
    expect(result.optimized).toBe(true);
    expect(meta.format).toBe("webp");
    // Orientation 6 is a portrait photo stored sideways: it comes out upright.
    expect([meta.width, meta.height]).toEqual([Math.round(MAX_EDGE * 3024 / 4032), MAX_EDGE]);
    expect(meta.exif).toBeUndefined(); expect(meta.xmp).toBeUndefined(); expect(meta.orientation).toBeUndefined();
    expect(result.after).toBeLessThan(result.before);
  });

  test("transparency is kept", async () => {
    const input = await sharp({ create: { width: 600, height: 600, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 0 } } })
      .composite([{ input: Buffer.from('<svg width="600" height="600"><circle cx="300" cy="300" r="200" fill="#96702e"/></svg>') }]).png().toBuffer();
    const result = await optimizeGalleryPhoto(input, "image/png");
    const meta = await sharp(result.buffer).metadata();
    expect(meta.format).toBe("webp"); expect(meta.hasAlpha).toBe(true);
    const corner = await sharp(result.buffer).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
    expect(corner[3]).toBe(0);
  });

  test("a small, clean WebP is stored as it came, not recompressed", async () => {
    const input = await sharp({ create: { width: 1200, height: 900, channels: 3, background: "#335577" } }).webp({ quality: 80 }).toBuffer();
    const result = await optimizeGalleryPhoto(input, "image/webp");
    expect(result.optimized).toBe(false); expect(result.buffer).toBe(input);
  });

  test("a small photo is never enlarged", async () => {
    const result = await optimizeGalleryPhoto(await photo(800, 600), "image/jpeg");
    expect([result.width, result.height]).toEqual([800, 600]);
  });

  test("files that are not real images, mismatched, tiny or extreme are refused", async () => {
    const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
    await expect(optimizeGalleryPhoto(fakePng, "image/png")).rejects.toMatchObject({ status: 400 });
    await expect(optimizeGalleryPhoto(await photo(800, 600), "image/png")).rejects.toMatchObject({ status: 400, message: /does not match/ });
    await expect(optimizeGalleryPhoto(await photo(120, 120), "image/jpeg")).rejects.toMatchObject({ status: 400, message: /at least 200/ });
    await expect(optimizeGalleryPhoto(await photo(2400, 250), "image/jpeg")).rejects.toMatchObject({ status: 400, message: /long and narrow/ });
    const gif = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#000" } }).gif().toBuffer();
    await expect(optimizeGalleryPhoto(gif)).rejects.toMatchObject({ status: 400 });
  });

  test("uploads are checked against the gallery size limit before decoding, and prepared as WebP data", async () => {
    expect(() => parseImageUpload(`data:image/jpeg;base64,${Buffer.alloc(GALLERY_LIMIT_BYTES + 10, 1).toString("base64")}`, GALLERY_LIMIT_BYTES)).toThrow(/12 MB/);
    const prepared = await prepareGalleryPhoto(`data:image/jpeg;base64,${(await photo(3000, 2000)).toString("base64")}`);
    expect(prepared.dataUri.startsWith("data:image/webp;base64,")).toBe(true);
    expect(prepared.optimized).toBe(true);
  });
});
