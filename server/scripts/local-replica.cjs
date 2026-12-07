// Local development/test utility. Never reads dotenv, accepts a remote URI or runs server.js.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { MongoClient } = require("mongoose").mongo;

async function startLocalReplica({ binary, port = 0, database = "vowlink_local" } = {}) {
  if (!/^[a-z][a-z0-9_]*$/.test(database)) throw new Error("Use a simple local-only database name.");
  binary ||= process.platform === "win32"
    ? path.join(os.homedir(), ".cache", "mongodb-binaries", "mongod-x64-win32-8.2.6.exe") : "mongod";
  if (path.isAbsolute(binary) && !fs.existsSync(binary)) throw new Error("Pass an installed mongod executable path.");
  port = await new Promise((resolve, reject) => {
    const probe = net.createServer(); probe.once("error", reject);
    probe.listen(port, "127.0.0.1", () => { const chosen = probe.address().port; probe.close(() => resolve(chosen)); });
  });
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vowlink-replica-"));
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
  async function stop() {
    if (stopped) return;
    stopped = true;
    await client?.close();
    if (child.exitCode === null && child.pid) {
      await new Promise((resolve) => { child.once("exit", resolve); child.kill(); });
    }
  }
  try {
    const deadline = Date.now() + 45000;
    while (true) {
      if (launchError || child.exitCode !== null) throw new Error(`Local mongod failed to start (${launchError?.code || child.exitCode}); log: ${path.join(directory, "mongo.log")}. ${diagnostics}`);
      client = new MongoClient(`mongodb://127.0.0.1:${port}/?directConnection=true`, { serverSelectionTimeoutMS: 700 });
      try { await client.connect(); break; }
      catch (error) { await client.close(); if (Date.now() >= deadline) throw new Error(`Local mongod startup timed out: ${error.message}. Log: ${path.join(directory, "mongo.log")}. ${diagnostics}`); await delay(100); }
    }
    await client.db("admin").command({ replSetInitiate: { _id: replicaSet, members: [{ _id: 0, host: `127.0.0.1:${port}` }] } });
    while (!(await client.db("admin").command({ hello: 1 })).isWritablePrimary) {
      if (Date.now() >= deadline) throw new Error("Local replica-set election timed out.");
      await delay(100);
    }
    await client.close(); client = null;
    return { uri: `mongodb://127.0.0.1:${port}/${database}?replicaSet=${replicaSet}`, directory, port, stop };
  } catch (error) { await stop(); throw error; }
}

if (require.main === module) {
  startLocalReplica({ binary: process.argv[2], port: 27027 }).then((replica) => {
    console.log(`Fresh local development replica set ready. Set MONGO_URI=${replica.uri}`);
    console.log("Synthetic/local data only. This temporary database is new on each launch. Ctrl+C stops it.");
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, async () => { await replica.stop(); process.exit(0); });
  }).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { startLocalReplica };
