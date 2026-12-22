// Opt-in local FAQ QA. Never loads dotenv or starts the production server/scheduler.
const path = require("node:path");
const net = require("node:net");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");

const checkOnly = process.argv.includes("--check");
const binary = process.argv.slice(2).find((arg) => arg !== "--check");
// Strip inherited provider configuration before loading any application modules.
for (const key of Object.keys(process.env)) {
  if (!/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|HOME)$/i.test(key)) delete process.env[key];
}
Object.assign(process.env, {
  NODE_ENV: "development", JWT_SECRET: crypto.randomBytes(32).toString("hex"),
  JWT_REFRESH_SECRET: crypto.randomBytes(32).toString("hex"),
  PUBLIC_SITE_URL: "http://localhost:5188", CLIENT_URL: "http://localhost:5188",
});
// This process may contact loopback only, including through imported route helpers.
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof options === "object" ? options.host : args[1];
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) throw new Error("Local FAQ QA blocks external connections.");
  return connect.apply(this, args);
};
const fetchLocal = globalThis.fetch;
globalThis.fetch = (url, options) => {
  if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname)) throw new Error("Local FAQ QA blocks external fetch.");
  return fetchLocal(url, options);
};

const children = [];
let server;
let replica;
async function available(port) {
  await new Promise((resolve, reject) => {
    const probe = net.createServer(); probe.once("error", reject);
    probe.listen(port, "127.0.0.1", () => probe.close(resolve));
  });
}
async function main() {
  if (!checkOnly) { await available(27027); await available(5055); await available(5188); }
  replica = await require("./local-replica.cjs").startLocalReplica({ binary, port: checkOnly ? 0 : 27027, database: "vowlink_faq_qa" });
  const mongoose = require("mongoose");
  await mongoose.connect(replica.uri, { serverSelectionTimeoutMS: 10000 });
  const User = require("../models/User");
  const Invitation = require("../models/Invitation");
  const user = await User.create({ partner1Name: "Local", partner2Name: "QA Couple", email: "faq-qa@example.test",
    password: await require("bcryptjs").hash("FaqLocalOnly123!", 10), tier: "pro", weddingDate: new Date("2027-06-12T12:00:00Z"),
    venue: "Local test venue", weddingSite: { faq: { enabled: false, items: [{ question: "Where can we park?", answer: "Use the local test venue car park." }] } } });
  await Invitation.create({ userId: user._id, guestName: "Local QA Guest", slug: "local-faq-qa", greeting: "Hello Local QA Guest",
    customMessage: "You are invited to our local test wedding.", checkInToken: crypto.randomBytes(24).toString("hex") });
  const express = require("express");
  const app = express();
  app.use(require("cors")({ origin: ["http://localhost:5188", "http://127.0.0.1:5188"] }));
  app.use(express.json());
  // Use real handlers, limited to FAQ editing and guest reads. No messaging/payment endpoints.
  app.use((req, res, next) => {
    const allowed = (req.method === "POST" && ["/api/auth/signup", "/api/auth/login", "/api/auth/refresh"].includes(req.path)) ||
      (["GET", "PUT"].includes(req.method) && req.path === "/api/auth/me") ||
      (req.method === "GET" && /^\/api\/invitations\/slug\/local-faq-qa(?:\/wishes)?$/.test(req.path));
    return allowed ? next() : res.status(404).json({ message: "This local QA server supports FAQ settings and guest reads only." });
  });
  app.use("/api/auth", require("../routes/authRoutes"));
  app.use("/api/invitations", require("../routes/invitationRoutes"));
  server = await new Promise((resolve) => { const listener = app.listen(checkOnly ? 0 : 5055, "127.0.0.1", () => resolve(listener)); });
  // Self-check the complete real API / database / public-projection round trip.
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const signup = await fetch(`${base}/auth/signup`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ partner1Name: "Local", partner2Name: "Signup QA", email: "signup-qa@example.test", password: "FaqLocalOnly123!" }) });
  if (signup.status !== 201) throw new Error("Local replica-set signup check failed.");
  const newAccount = await User.findOne({ email: "signup-qa@example.test" }).select("+defaultWorkspaceId");
  const Workspace = require("../models/EventWorkspace");
  if (!newAccount?.defaultWorkspaceId || await Workspace.countDocuments({ ownerUserId: newAccount._id }) !== 1) throw new Error("Local signup workspace mapping check failed.");
  const login = await fetch(`${base}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: user.email, password: "FaqLocalOnly123!" }) }).then((r) => r.json());
  const faq = { enabled: true, items: [{ question: "Local API check?", answer: "Saved through the real settings handler." }] };
  const save = async (value) => {
    const response = await fetch(`${base}/auth/me`, { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${login.accessToken}` }, body: JSON.stringify({ weddingSite: { faq: value } }) });
    if (!response.ok) throw new Error("Local FAQ save check failed.");
  };
  await save(faq);
  let guest = await fetch(`${base}/invitations/slug/local-faq-qa`).then((r) => r.json());
  if (guest.userId?.weddingSite?.faq?.items?.[0]?.answer !== faq.items[0].answer) throw new Error("Published FAQ projection check failed.");
  await save({ ...faq, enabled: false });
  guest = await fetch(`${base}/invitations/slug/local-faq-qa`).then((r) => r.json());
  if (guest.userId?.weddingSite) throw new Error("Draft FAQ omission check failed.");
  await save(faq);
  console.log("Local replica-set signup, workspace mapping, API/database/projection checks passed (published and disabled).");
  if (checkOnly) { await shutdown(); return; }
  const vite = spawn(process.execPath, [path.resolve(__dirname, "../../client/node_modules/vite/bin/vite.js"), "--host", "127.0.0.1", "--port", "5188", "--strictPort"], {
    cwd: path.resolve(__dirname, "../../client"), windowsHide: true, stdio: "inherit",
    env: { ...process.env, VITE_API_URL: `${base}`, VITE_GOOGLE_MAPS_API_KEY: "" },
  });
  children.push(vite);
  vite.on("error", () => shutdown(1));
  console.log("Login: http://localhost:5188/admin/login — faq-qa@example.test / FaqLocalOnly123!");
  console.log("Guest: http://localhost:5188/invite/local-faq-qa");
  console.log("Synthetic session only. Restart creates a fresh database. Ctrl+C stops all QA processes.");
}
async function shutdown(code = 0) {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  for (const child of children) child.kill();
  await require("mongoose").disconnect();
  await replica?.stop();
  process.exit(code);
}
process.on("SIGINT", () => shutdown());
process.on("SIGTERM", () => shutdown());
main().catch((error) => { console.error(error.message); shutdown(1); });
