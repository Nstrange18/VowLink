// Local development/test utility. Never reads dotenv, accepts a remote URI or runs server.js.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { MongoClient } = require("mongoose").mongo;

// Temporary databases live in the system temp folder (about 200 MB each). Each one is removed
// when its run stops; a run that was killed instead leaves its folder behind, so every new run
// also clears folders whose database is no longer running.
const PREFIX = "vowlink-replica-";
const removeFolder = (directory) => { try { fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* A file still held open on Windows: the next sweep retries. */ } };
const running = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === "EPERM"; } };

function sweepStaleReplicas(now = Date.now()) {
  let entries = [];
  try { entries = fs.readdirSync(os.tmpdir(), { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(PREFIX)) continue;
    const directory = path.join(os.tmpdir(), entry.name);
    try {
      // Leave anything from the last 10 minutes alone: it may still be starting up.
      if (now - fs.statSync(directory).mtimeMs < 10 * 60 * 1000) continue;
      // mongod writes its process id to mongod.lock while running and empties it on a clean stop.
      const lock = path.join(directory, "mongod.lock");
      const pid = fs.existsSync(lock) ? Number.parseInt(fs.readFileSync(lock, "utf8").trim(), 10) : NaN;
      if (Number.isInteger(pid) && pid > 0 && running(pid)) continue;
      removeFolder(directory);
    } catch { /* Unreadable or in use: leave it. */ }
  }
}

// A mongod left running on a persistent folder (its parent was killed) holds the lock; ask it
// to shut down cleanly before starting again on the same folder.
async function shutDownLeftover(dbPath) {
  const lock = path.join(dbPath, "mongod.lock");
  const pid = fs.existsSync(lock) ? Number.parseInt(fs.readFileSync(lock, "utf8").trim(), 10) : NaN;
  if (!Number.isInteger(pid) || pid <= 0 || !running(pid)) return;
  const log = fs.existsSync(path.join(dbPath, "mongo.log")) ? fs.readFileSync(path.join(dbPath, "mongo.log"), "utf8").slice(-200000) : "";
  const port = Number([...log.matchAll(/"port":(\d+)/g)].pop()?.[1]);
  if (port) {
    try {
      const client = new MongoClient(`mongodb://127.0.0.1:${port}/?directConnection=true`, { serverSelectionTimeoutMS: 2000 });
      await client.connect(); await client.db("admin").command({ shutdown: 1, force: true }).catch(() => {}); await client.close().catch(() => {});
    } catch { /* fall back to stopping the process */ }
  }
  for (let i = 0; i < 100 && running(pid); i += 1) await delay(100);
  if (running(pid)) { try { process.kill(pid); } catch { /* gone */ } for (let i = 0; i < 50 && running(pid); i += 1) await delay(100); }
}

// A persistent data folder (dbPath) is used as given and never removed: the local showcase
// keeps its data across restarts. Without one, a fresh temporary folder is used and removed
// when the run stops, which keeps automated tests isolated from the showcase.
async function startLocalReplica({ binary, port = 0, database = "vowlink_local", keep = process.env.KEEP_LOCAL_REPLICA === "true", dbPath } = {}) {
  if (!/^[a-z][a-z0-9_]*$/.test(database)) throw new Error("Use a simple local-only database name.");
  binary ||= process.platform === "win32"
    ? path.join(os.homedir(), ".cache", "mongodb-binaries", "mongod-x64-win32-8.2.6.exe") : "mongod";
  if (path.isAbsolute(binary) && !fs.existsSync(binary)) throw new Error("Pass an installed mongod executable path.");
  port = await new Promise((resolve, reject) => {
    const probe = net.createServer(); probe.once("error", reject);
    probe.listen(port, "127.0.0.1", () => { const chosen = probe.address().port; probe.close(() => resolve(chosen)); });
  });
  sweepStaleReplicas();
  const persistent = Boolean(dbPath);
  if (persistent && (!path.isAbsolute(dbPath) || dbPath.startsWith(path.join(os.tmpdir(), PREFIX)))) throw new Error("Use an absolute persistent folder outside the temporary replica folders.");
  if (persistent) { fs.mkdirSync(dbPath, { recursive: true }); await shutDownLeftover(dbPath); }
  const directory = persistent ? dbPath : fs.mkdtempSync(path.join(os.tmpdir(), PREFIX));
  if (persistent) keep = true;
  const replicaSet = `vowlink-local-${port}`;
  const child = spawn(binary, ["--bind_ip", "127.0.0.1", "--port", String(port), "--replSet", replicaSet,
    "--dbpath", directory, "--logpath", path.join(directory, "mongo.log")], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let diagnostics = "";
  const capture = chunk => { diagnostics = (diagnostics + chunk.toString()).slice(-4000); };
  child.stdout.on("data", capture); child.stderr.on("data", capture);
  let launchError;
  child.once("error", (error) => { launchError = error; });
  let client;
  let stopped = false;
  async function stop({ keepFiles = keep } = {}) {
    if (stopped) return;
    stopped = true;
    await client?.close();
    if (child.exitCode === null && child.pid) {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      // A clean shutdown flushes everything to disk; kill only if it does not finish.
      try {
        const admin = new MongoClient(`mongodb://127.0.0.1:${port}/?directConnection=true`, { serverSelectionTimeoutMS: 2000 });
        await admin.connect();
        await admin.db("admin").command({ shutdown: 1, timeoutSecs: 5 }).catch(() => {});
        await admin.close().catch(() => {});
      } catch { /* not reachable: fall through to kill */ }
      const timer = setTimeout(() => child.kill(), 15000);
      await exited; clearTimeout(timer);
    }
    if (!keepFiles && !persistent) removeFolder(directory);
  }
  try {
    const deadline = Date.now() + 45000;
    while (true) {
      if (launchError || child.exitCode !== null) throw new Error(`Local mongod failed to start (${launchError?.code || child.exitCode}); log: ${path.join(directory, "mongo.log")}. ${diagnostics}`);
      client = new MongoClient(`mongodb://127.0.0.1:${port}/?directConnection=true`, { serverSelectionTimeoutMS: 700 });
      try { await client.connect(); break; }
      catch (error) { await client.close(); if (Date.now() >= deadline) throw new Error(`Local mongod startup timed out: ${error.message}. Log: ${path.join(directory, "mongo.log")}. ${diagnostics}`); await delay(100); }
    }
    // A persistent folder already holds its replica-set configuration from earlier runs.
    try { await client.db("admin").command({ replSetInitiate: { _id: replicaSet, members: [{ _id: 0, host: `127.0.0.1:${port}` }] } }); }
    catch (error) { if (!(persistent && /already initialized/i.test(error.message))) throw error; }
    while (!(await client.db("admin").command({ hello: 1 })).isWritablePrimary) {
      if (Date.now() >= deadline) throw new Error("Local replica-set election timed out.");
      await delay(100);
    }
    await client.close(); client = null;
    return { uri: `mongodb://127.0.0.1:${port}/${database}?replicaSet=${replicaSet}`, directory, port, stop };
  } catch (error) { await stop({ keepFiles: true }); throw error; } // keep mongo.log for diagnosis
}

if (require.main === module) {
  startLocalReplica({ binary: process.argv[2], port: 27027 }).then((replica) => {
    console.log(`Fresh local development replica set ready. Set MONGO_URI=${replica.uri}`);
    console.log("Synthetic/local data only. This temporary database is new on each launch. Ctrl+C stops it.");
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, async () => { await replica.stop(); process.exit(0); });
  }).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { startLocalReplica, sweepStaleReplicas };
