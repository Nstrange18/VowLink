// Isolated synthetic onboarding QA. Never loads dotenv/server.js or permits provider actions.
const net = require("node:net");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const args = process.argv.slice(2);
const offsetArg = args.find(arg => arg.startsWith("--port-offset="));
const offset = offsetArg ? Number(offsetArg.split("=")[1]) : 0;
if (!Number.isInteger(offset) || offset < 0 || offset > 1000 || args.some(arg => arg.startsWith("--") && arg !== "--check" && arg !== offsetArg)) throw new Error("Use --port-offset=0..1000 or --check.");
const ports = { mongo: 27029 + offset, api: 5057 + offset, web: 5190 + offset };
const origin = `http://localhost:${ports.web}`;
for (const key of Object.keys(process.env)) {
  if (!/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|HOME)$/i.test(key)) delete process.env[key];
}
Object.assign(process.env, { NODE_ENV: "development", JWT_SECRET: crypto.randomBytes(32).toString("hex"),
  JWT_REFRESH_SECRET: crypto.randomBytes(32).toString("hex"), PUBLIC_SITE_URL: origin });
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof options === "object" ? options.host : args[1];
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) throw new Error("Onboarding QA blocks external connections.");
  return connect.apply(this, args);
};
globalThis.fetch = () => { throw new Error("Onboarding QA blocks external fetch."); };
let replica, server, vite, stopping = false;
const checkOnly = process.argv.includes("--check");
async function available(port) {
  await new Promise((resolve, reject) => { const probe = net.createServer(); probe.once("error", reject);
    probe.listen(port, "127.0.0.1", () => probe.close(resolve)); });
}
async function stop(code = 0) {
  if (stopping) return; stopping = true;
  vite?.kill();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  await require("mongoose").disconnect(); await replica?.stop(); process.exit(code);
}
async function main() {
  if (!checkOnly) { await available(ports.mongo); await available(ports.api); await available(ports.web); }
  replica = await require("./local-replica.cjs").startLocalReplica({ port: checkOnly ? 0 : ports.mongo, database: "vowlink_events_qa",
    binary: args.find(arg => !arg.startsWith("--")) });
  const mongoose = require("mongoose"); await mongoose.connect(replica.uri);
  const express = require("express"), cors = require("cors");
  const app = express(); app.use(cors({ origin: [origin, `http://127.0.0.1:${ports.web}`] })); app.use(express.json());
  app.use("/api/accounts", require("../routes/accountRoutes"));
  app.use("/api/events", require("../routes/eventRoutes"));
  app.use("/api", require("../middleware/legacyEventBoundary").legacyEventBoundary);
  // Real dashboard reads only. Mutating legacy, payment and messaging routes stay unavailable.
  app.use((req, res, next) => {
    const auth = (req.method === "POST" && /^\/api\/auth\/(login|refresh|signup)$/.test(req.path)) ||
      (req.method === "GET" && ["/api/auth/me", "/api/auth/registry/gifts"].includes(req.path));
    const dashboardRead = req.method === "GET" && ["/api/invitations", "/api/rsvps", "/api/whatsapp/reminders/history"].includes(req.path);
    return auth || dashboardRead ? next() : res.sendStatus(404);
  });
  app.use("/api/auth", require("../routes/authRoutes"));
  app.use("/api/invitations", require("../routes/invitationRoutes"));
  app.use("/api/rsvps", require("../routes/rsvpRoutes"));
  app.use("/api/whatsapp", require("../routes/whatsappRoutes"));
  server = await new Promise((resolve, reject) => { const listener = app.listen(checkOnly ? 0 : ports.api, "127.0.0.1", () => resolve(listener)); listener.once("error", reject); });
  const bcrypt = require("bcryptjs");
  const User = require("../models/User");
  await User.create({ email: "legacy-events-qa@example.test", password: await bcrypt.hash("EventsLocalOnly123!", 10), partner1Name: "Legacy", partner2Name: "Wedding", tier: "pro" });
  await Promise.all([User.init(), require("../models/EventWorkspace").init()]);
  console.log("Synthetic onboarding API and replica set ready; no external providers configured.");
  if (checkOnly) { await stop(); return; }
  vite = spawn(process.execPath, [path.resolve(__dirname, "../../client/node_modules/vite/bin/vite.js"), "--host", "127.0.0.1", "--port", String(ports.web), "--strictPort"],
    { cwd: path.resolve(__dirname, "../../client"), windowsHide: true, stdio: "inherit", env: { ...process.env, VITE_API_URL: `http://127.0.0.1:${ports.api}/api`, VITE_GOOGLE_MAPS_API_KEY: "" } });
  vite.once("error", () => stop(1));
  console.log(`Signup: ${origin}/signup | Resume: ${origin}/events`);
  console.log("Legacy login: legacy-events-qa@example.test / EventsLocalOnly123! (dashboard reads only; no paid services)");
  console.log("Fresh temporary data on every launch. Ctrl+C stops QA processes.");
}
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => stop());
main().catch(error => { console.error(error.message); stop(1); });
