const fs = require("node:fs");
const path = require("node:path");
const { CURATED_SOUNDTRACKS, mediaUrlProblem } = require("../utils/mediaPolicy");
const { optimizeImage } = require("../services/imageOptimizer");
const sharp = require("sharp");
jest.setTimeout(30000);

test("the server's soundtrack list matches the Settings picker", () => {
  const source = fs.readFileSync(path.join(__dirname, "../../client/src/components/settings/MusicSelector.jsx"), "utf8");
  const clientUrls = [...source.matchAll(/url:\s*"([^"]+)"/g)].map((match) => match[1]);
  expect(clientUrls).toEqual([...CURATED_SOUNDTRACKS]);
});

test("media addresses: unchanged values keep working, unsafe ones are refused", () => {
  expect(mediaUrlProblem("musicUrl", "https://old.example/song.mp3", { current: "https://old.example/song.mp3" })).toBe("");
  expect(mediaUrlProblem("musicUrl", "")).toBe("");
  for (const value of ["javascript:alert(1)", "vbscript:x", "file:///etc/passwd", "https://169.254.169.254/latest", "http://localhost/a.mp3", "ftp://x/a.mp3", "/\\evil.example/a.webp"])
    expect(mediaUrlProblem("musicUrl", value)).not.toBe("");
  expect(mediaUrlProblem("couplePhotoUrl", "https://media.example/a.webp", { uploads: [{ url: "https://media.example/a.webp", kind: "audio" }] })).not.toBe("");
  expect(mediaUrlProblem("couplePhotoUrl", "https://media.example/a.webp", { uploads: [{ url: "https://media.example/a.webp", kind: "image" }] })).toBe("");
  expect(mediaUrlProblem("customCardBg", "/templates/Cream Floral Elegance.webp")).toBe("");
  expect(mediaUrlProblem("customCardBg", "/templates/../../x.webp")).not.toBe("");
});

test("artwork keeps fine lettering: higher quality, full colour detail, never stored larger than it arrived", async () => {
  const art = await sharp({ create: { width: 1200, height: 1150, channels: 3, background: "#fbf6ea" } })
    .composite([{ input: Buffer.from('<svg width="1200" height="1150"><text x="60" y="560" font-size="22" fill="#7a1f2b">Saturday, the first of June</text></svg>') }]).png().toBuffer();
  const asArtwork = await optimizeImage(art, "image/png", "artwork");
  const asPhoto = await optimizeImage(art, "image/png", "photo");
  expect(asArtwork.optimized).toBe(true);
  // Compare each against the original around the lettering: artwork must be closer.
  const region = { left: 40, top: 520, width: 420, height: 60 };
  const raw = async (buffer) => sharp(buffer).extract(region).removeAlpha().raw().toBuffer();
  const [original, artwork, photo] = await Promise.all([raw(art), raw(asArtwork.buffer), raw(asPhoto.buffer)]);
  const error = (other) => original.reduce((sum, value, index) => sum + Math.abs(value - other[index]), 0) / original.length;
  expect(error(artwork)).toBeLessThan(error(photo));
  // An already compact clean WebP is not recompressed into something bigger.
  const compact = await sharp(art).webp({ quality: 60 }).toBuffer();
  const kept = await optimizeImage(compact, "image/webp", "artwork");
  expect(kept.after).toBeLessThanOrEqual(compact.length);
});

