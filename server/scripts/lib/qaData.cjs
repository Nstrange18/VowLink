// Persistent local QA showcase data: one folder holds the database, uploaded media, signing
// keys and backups, so they survive restarts and are backed up together.
//
//   <data dir>/db/        MongoDB data files (persistent replica set)
//   <data dir>/media/     uploaded photos, music and invitation artwork
//   <data dir>/keys.json  JWT signing keys (sessions stay valid across restarts)
//   <data dir>/backups/<stamp>-<label>/  db.json (canonical EJSON) + media/ + manifest.json
//
// Automated tests never use this folder: they start their own temporary databases.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const KEEP_BACKUPS = 15;
const defaultDataDir = (apiPort) => path.join(os.homedir(), ".vowlink-qa", String(apiPort));

function layout(dataDir) {
  const dirs = { root: dataDir, db: path.join(dataDir, "db"), media: path.join(dataDir, "media"), backups: path.join(dataDir, "backups"), keys: path.join(dataDir, "keys.json") };
  for (const dir of [dirs.root, dirs.db, dirs.media, dirs.backups]) fs.mkdirSync(dir, { recursive: true });
  return dirs;
}

// Signing keys: kept in the data folder. A first run carries over the older per-port key file
// from the temp folder, so people already signed in stay signed in.
function signingKeys(dirs, legacyFile) {
  const valid = (keys) => keys && /^[a-f0-9]{64}$/.test(keys.jwt) && /^[a-f0-9]{64}$/.test(keys.refresh);
  for (const file of [dirs.keys, legacyFile]) {
    try { const keys = JSON.parse(fs.readFileSync(file, "utf8")); if (valid(keys)) { if (file !== dirs.keys) fs.writeFileSync(dirs.keys, JSON.stringify(keys), { mode: 0o600 }); return keys; } } catch { /* next */ }
  }
  const fresh = { jwt: crypto.randomBytes(32).toString("hex"), refresh: crypto.randomBytes(32).toString("hex") };
  fs.writeFileSync(dirs.keys, JSON.stringify(fresh), { mode: 0o600 });
  return fresh;
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

// Database and media together, so a restore never pairs records with missing files.
async function backup(db, dirs, label = "manual") {
  const { EJSON } = require("bson");
  const target = path.join(dirs.backups, `${stamp()}-${label.replace(/[^a-z0-9-]/gi, "")}`);
  fs.mkdirSync(path.join(target, "media"), { recursive: true });
  const data = {};
  for (const { name } of await db.listCollections().toArray()) if (!name.startsWith("system.")) data[name] = await db.collection(name).find({}).toArray();
  fs.writeFileSync(path.join(target, "db.json"), EJSON.stringify(data, { relaxed: false }));
  let files = 0;
  for (const name of fs.readdirSync(dirs.media)) { fs.copyFileSync(path.join(dirs.media, name), path.join(target, "media", name)); files += 1; }
  const counts = Object.fromEntries(Object.entries(data).map(([name, docs]) => [name, docs.length]));
  fs.writeFileSync(path.join(target, "manifest.json"), JSON.stringify({ createdAt: new Date().toISOString(), label, mediaFiles: files, collections: counts }, null, 2));
  prune(dirs);
  return { path: target, mediaFiles: files, collections: counts };
}

function prune(dirs) {
  const all = fs.readdirSync(dirs.backups).filter((name) => fs.existsSync(path.join(dirs.backups, name, "manifest.json"))).sort();
  for (const name of all.slice(0, Math.max(0, all.length - KEEP_BACKUPS))) fs.rmSync(path.join(dirs.backups, name), { recursive: true, force: true });
}

// Restore replaces the database and adds back media files. It always takes a backup of the
// current state first, so a restore can itself be undone.
async function restore(db, dirs, source, { importOnly = false } = {}) {
  const { EJSON } = require("bson");
  const file = fs.statSync(source).isDirectory() ? path.join(source, "db.json") : source;
  const data = EJSON.parse(fs.readFileSync(file, "utf8"), { relaxed: false });
  if (!importOnly) await backup(db, dirs, "before-restore");
  for (const [name, docs] of Object.entries(data)) { const collection = db.collection(name); await collection.deleteMany({}); if (docs.length) await collection.insertMany(docs); }
  const mediaSource = fs.statSync(source).isDirectory() ? path.join(source, "media") : null;
  let copied = 0;
  if (mediaSource && fs.existsSync(mediaSource)) for (const name of fs.readdirSync(mediaSource)) {
    const to = path.join(dirs.media, name);
    if (!fs.existsSync(to)) { fs.copyFileSync(path.join(mediaSource, name), to); copied += 1; }
  }
  return { collections: Object.keys(data).length, mediaCopied: copied };
}

// Copies media files that are not already present (never overwrites or deletes).
function importMedia(dirs, fromDir) {
  let copied = 0;
  for (const name of fs.readdirSync(fromDir)) {
    const to = path.join(dirs.media, name);
    if (!fs.existsSync(to) && fs.statSync(path.join(fromDir, name)).isFile()) { fs.copyFileSync(path.join(fromDir, name), to); copied += 1; }
  }
  return copied;
}

module.exports = { defaultDataDir, layout, signingKeys, backup, restore, importMedia, KEEP_BACKUPS };
