// Which media addresses a couple may save in Settings (December 2026). The server never
// fetches any of these addresses; guests' browsers load them. So the rules are about what a
// guest page is allowed to point at: only files this couple uploaded through VowLink, the
// built-in assets shipped with the site, the curated public-domain soundtracks, Spotify
// embeds, or the exact value the account already had (so existing pages keep working).

// Must match CURATED_SOUNDTRACKS in client/src/components/settings/MusicSelector.jsx
// (a unit test compares them).
const CURATED_SOUNDTRACKS = Object.freeze([
  "https://en.freepd.cn/api/music/526f6d616e63652f4c6f76656c79205069616e6f20536f6e672e6d7033",
  "https://en.freepd.cn/api/music/526f6d616e63652f427572742773205265717569656d2e6d7033",
  "https://en.freepd.cn/api/music/526f6d616e63652f49736f6c6174696f6e2057616c747a2e6d7033",
  "https://en.freepd.cn/api/music/526f6d616e63652f4368616d7020646520746f75726e65736f6c2e6d7033",
  "https://en.freepd.cn/api/music/526f6d616e63652f486f72697a6f6e20466c6172652e6d7033",
  "https://en.freepd.cn/api/music/526f6d616e63652f42726f746865727320556e6974652e6d7033",
]);
const SPOTIFY = /^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?(?:track|album|playlist|episode)\/[A-Za-z0-9]{10,40}(?:\?[A-Za-z0-9=&_.%-]{0,200})?$/;
// A file shipped with the site, such as "/templates/Cream Floral Elegance.webp": a single
// leading slash, plain path segments, an image extension, no "..", no scheme, no host.
const SITE_IMAGE = /^\/(?!\/)(?:[A-Za-z0-9 _().,'&-]+\/){0,4}[A-Za-z0-9 _().,'&-]+\.(?:webp|png|jpe?g|svg)$/;
const siteImage = (value) => SITE_IMAGE.test(value) && !value.split("/").includes("..");

const RULES = {
  musicUrl: { kind: "audio", allow: (value) => CURATED_SOUNDTRACKS.includes(value) || SPOTIFY.test(value), label: "music" },
  couplePhotoUrl: { kind: "image", allow: () => false, label: "couple photo" },
  customCardBg: { kind: "image", allow: siteImage, label: "card background" },
  pageBgTemplate: { kind: "image", allow: siteImage, label: "page background" },
};

// Returns an error message, or "" when the value may be saved.
function mediaUrlProblem(field, value, { current = "", uploads = [] } = {}) {
  const rule = RULES[field];
  if (!rule) return "";
  if (value === "" || value === null) return "";
  if (typeof value !== "string" || value.length > 2048) return `That ${rule.label} could not be used.`;
  if (value === current) return ""; // unchanged: existing pages keep working
  if (rule.allow(value)) return "";
  if (uploads.some((item) => item.url === value && item.kind === rule.kind)) return "";
  return `Upload the ${rule.label} through VowLink${field === "musicUrl" ? ", choose a listed soundtrack or paste a Spotify link" : ""}. Other web addresses cannot be used.`;
}

module.exports = { CURATED_SOUNDTRACKS, SPOTIFY, mediaUrlProblem, siteImage, RULES };
