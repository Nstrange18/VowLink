#!/usr/bin/env node
// Back up or restore the persistent local QA showcase (database and media together).
//   node scripts/qa-data.cjs backup  [--port-offset=110] [--data-dir=<dir>]
//   node scripts/qa-data.cjs stop    [--port-offset=110]   (clean stop with a backup)
//   node scripts/qa-data.cjs list    [--port-offset=110] [--data-dir=<dir>]
//   node scripts/qa-data.cjs restore <backup folder> --confirm [--port-offset=110] [--data-dir=<dir>]
// Needs the QA site running (it talks to its local database). Restore takes a backup of the
// current state first, so it can be undone. Local databases only.
const path = require("node:path");
const fs = require("node:fs");
const qaData = require("./lib/qaData.cjs");
const args = process.argv.slice(2);
const valueOf = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const offset = Number(valueOf("port-offset") || 0);
const ports = { mongo: 27029 + offset, api: 5057 + offset };
const dirs = qaData.layout(path.resolve(valueOf("data-dir") || qaData.defaultDataDir(ports.api)));
(async () => {
  const [command, source] = args.filter((arg) => !arg.startsWith("--"));
  if (command === "stop") { fs.writeFileSync(path.join(dirs.root, "stop-request"), new Date().toISOString()); console.log("Asked the QA site to stop cleanly (it takes a backup first)."); return; }
  if (command === "list") {
    for (const name of fs.readdirSync(dirs.backups).sort()) {
      try { const m = JSON.parse(fs.readFileSync(path.join(dirs.backups, name, "manifest.json"), "utf8")); console.log(`${name}  users:${m.collections.users ?? 0} events:${m.collections.eventworkspaces ?? 0} media:${m.mediaFiles}`); } catch { /* not a backup */ }
    }
    return;
  }
  if (!["backup", "restore"].includes(command)) throw new Error("Use backup, list or restore <folder> --confirm.");
  if (command === "restore" && (!source || !args.includes("--confirm"))) throw new Error("Restore replaces the QA database: pass the backup folder and --confirm.");
  const { MongoClient } = require("mongodb");
  const client = await MongoClient.connect(`mongodb://127.0.0.1:${ports.mongo}/vowlink_events_qa?directConnection=true`, { serverSelectionTimeoutMS: 3000 });
  try {
    const db = client.db();
    if (command === "backup") { const saved = await qaData.backup(db, dirs, "manual"); console.log(`Backup: ${saved.path} (${saved.mediaFiles} media files)`); }
    else { const result = await qaData.restore(db, dirs, path.resolve(source)); console.log(`Restored ${result.collections} collections; ${result.mediaCopied} media files added back. The previous state was backed up first.`); }
  } finally { await client.close(); }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
