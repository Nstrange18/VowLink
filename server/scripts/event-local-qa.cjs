// Isolated synthetic onboarding QA. Never loads dotenv/server.js or permits provider actions.
const net = require("node:net");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const args = process.argv.slice(2);
const offsetArg = args.find((arg) => arg.startsWith("--port-offset="));
const offset = offsetArg ? Number(offsetArg.split("=")[1]) : 0;
// Persistent showcase data (default) lives in one folder outside the repo and the temp folder.
// --ephemeral (and --check) use a throwaway database instead. --import=<backup folder or db.json>
// and --import-media=<folder> fill an EMPTY persistent database once; they never overwrite.
const valueOf = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const VALUE_ARGS = ["port-offset", "data-dir", "import", "import-media"];
if (
  !Number.isInteger(offset) ||
  offset < 0 ||
  offset > 1000 ||
  args.some(
    (arg) => arg.startsWith("--") && !["--check", "--no-web", "--ephemeral"].includes(arg) && !VALUE_ARGS.some((name) => arg.startsWith(`--${name}=`)),
  )
)
  throw new Error("Use --port-offset=0..1000, --data-dir=, --import=, --import-media=, --ephemeral, --check or --no-web.");
const ports = { mongo: 27029 + offset, api: 5057 + offset, web: 5190 + offset };
const qaData = require("./lib/qaData.cjs");
const persistent = !args.includes("--check") && !args.includes("--ephemeral");
const dirs = persistent ? qaData.layout(path.resolve(valueOf("data-dir") || qaData.defaultDataDir(ports.api))) : null;
const origin = `http://localhost:${ports.web}`;
for (const key of Object.keys(process.env)) {
  if (
    !/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|HOME)$/i.test(
      key,
    )
  )
    delete process.env[key];
}
// Signing keys for this QA port live in the OS temp folder (never the repo), so a restart
// keeps people signed in when the data is restored. Delete the file to sign everyone out.
const secretsFile = path.join(
  require("node:os").tmpdir(),
  `vowlink-qa-session-${ports.api}.json`,
);
const qaSecrets = dirs ? qaData.signingKeys(dirs, secretsFile) : (() => {
  try {
    const saved = JSON.parse(
      require("node:fs").readFileSync(secretsFile, "utf8"),
    );
    if (
      /^[a-f0-9]{64}$/.test(saved.jwt) &&
      /^[a-f0-9]{64}$/.test(saved.refresh)
    )
      return saved;
  } catch {
    /* first run */
  }
  const fresh = {
    jwt: crypto.randomBytes(32).toString("hex"),
    refresh: crypto.randomBytes(32).toString("hex"),
  };
  require("node:fs").writeFileSync(secretsFile, JSON.stringify(fresh), {
    mode: 0o600,
  });
  return fresh;
})();
Object.assign(process.env, {
  NODE_ENV: "development",
  JWT_SECRET: qaSecrets.jwt,
  JWT_REFRESH_SECRET: qaSecrets.refresh,
  PUBLIC_SITE_URL: origin,
  // Local copy only: accounts from before this time see the welcome to the new VowLink once.
  WELCOME_TOUR_LAUNCH_AT: "2026-12-21T09:00:00Z",
});
// Optional local WhatsApp live test. Off unless server/.env sets WHATSAPP_LIVE_TEST=true
// and WHATSAPP_LIVE_TEST_NUMBERS. Only the WhatsApp settings are copied from that file,
// and the only outside address allowed is Meta's Graph API.
const liveTest = (() => {
  if (args.includes("--check") || args.includes("--ephemeral")) return false;
  let saved = {};
  try { saved = require("dotenv").parse(require("node:fs").readFileSync(path.join(__dirname, "..", ".env"))); } catch { return false; }
  if (!/^(true|1|yes|on)$/i.test(String(saved.WHATSAPP_LIVE_TEST || "").trim()) || !String(saved.WHATSAPP_LIVE_TEST_NUMBERS || "").trim()) return false;
  for (const [key, value] of Object.entries(saved)) if (/^WHATSAPP_/.test(key)) process.env[key] = value;
  return true;
})();
const GRAPH_HOST = "graph.facebook.com";
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof options === "object" ? options.host : args[1];
  if (!["127.0.0.1", "localhost", "::1"].includes(host) && !(liveTest && host === GRAPH_HOST))
    throw new Error("Onboarding QA blocks external connections.");
  return connect.apply(this, args);
};
const realFetch = globalThis.fetch;
globalThis.fetch = (url, ...rest) => {
  if (liveTest && new URL(String(url)).hostname === GRAPH_HOST) {
    // Second guard for every sender (weddings and reminders too): only listed numbers.
    const { normalizeWhatsAppPhone } = require("../utils/whatsappCloud");
    const allowed = String(process.env.WHATSAPP_LIVE_TEST_NUMBERS).split(/[,;]+/).map(normalizeWhatsAppPhone).filter(Boolean);
    let to = "";
    try { to = normalizeWhatsAppPhone(JSON.parse(rest[0]?.body || "{}").to); } catch { /* not a message */ }
    if (!to || !allowed.includes(to)) return Promise.reject(new Error("Live test sends only to WHATSAPP_LIVE_TEST_NUMBERS."));
    return realFetch(url, ...rest);
  }
  throw new Error("Onboarding QA blocks external fetch.");
};
if (liveTest) console.log("WhatsApp live test is ON: One-Send sends real messages, only to WHATSAPP_LIVE_TEST_NUMBERS.");
let replica,
  server,
  vite,
  stopping = false;
const checkOnly = process.argv.includes("--check");
async function available(port) {
  await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(port, "127.0.0.1", () => probe.close(resolve));
  });
}
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  vite?.kill();
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  // A clean stop takes a coordinated database and media backup first.
  if (dirs && require("mongoose").connection.readyState === 1) {
    try { const saved = await qaData.backup(require("mongoose").connection.db, dirs, "on-stop"); console.log(`Backup taken on stop: ${saved.path}`); }
    catch (error) { console.error(`Backup on stop failed: ${error.message}`); }
  }
  await require("mongoose").disconnect();
  await replica?.stop();
  process.exit(code);
}
async function main() {
  // A run that was killed (not stopped) can leave its dev server behind: end it first.
  const pidFile = dirs ? path.join(dirs.root, "processes.json") : null;
  if (pidFile) {
    try {
      const old = JSON.parse(require("node:fs").readFileSync(pidFile, "utf8"));
      if (old.web) { try { process.kill(old.web); } catch { /* already gone */ } await new Promise((resolve) => setTimeout(resolve, 500)); }
    } catch { /* first run */ }
  }
  if (!checkOnly) {
    await available(ports.mongo);
    await available(ports.api);
    await available(ports.web);
  }
  replica = await require("./local-replica.cjs").startLocalReplica({
    port: checkOnly ? 0 : ports.mongo,
    database: "vowlink_events_qa",
    binary: args.find((arg) => !arg.startsWith("--")),
    ...(dirs ? { dbPath: dirs.db } : {}),
  });
  const mongoose = require("mongoose");
  await mongoose.connect(replica.uri);
  const qaDb = mongoose.connection.db;
  let seeded = Boolean(await qaDb.collection("qa_meta").findOne({ _id: "seed" }));
  if (dirs) {
    const users = await qaDb.collection("users").countDocuments();
    if (!seeded && users > 0) seeded = true; // data from an import or an earlier run
    const importFrom = valueOf("import"), importMediaFrom = valueOf("import-media");
    if (importFrom && users > 0) console.log("Skipped --import: this persistent database already has data, and imports never overwrite it.");
    if (importFrom && users === 0) {
      const result = await qaData.restore(qaDb, dirs, path.resolve(importFrom), { importOnly: true });
      seeded = true;
      console.log(`Imported ${result.collections} collections${result.mediaCopied ? ` and ${result.mediaCopied} media files` : ""} into the persistent database.`);
    }
    if (importMediaFrom) console.log(`Copied ${qaData.importMedia(dirs, path.resolve(importMediaFrom))} media files that were missing.`);
    if (seeded) {
      await qaDb.collection("qa_meta").updateOne({ _id: "seed" }, { $setOnInsert: { at: new Date() } }, { upsert: true });
      const saved = await qaData.backup(qaDb, dirs, "on-start");
      console.log(`Backup taken on start: ${saved.path}`);
    }
    console.log(`Persistent QA data: ${dirs.root} (database, media, keys and backups). Restarts keep everything.`);
    // A clean stop from another terminal: `node scripts/qa-data.cjs stop` leaves this file.
    const stopFile = require("node:path").join(dirs.root, "stop-request");
    try { require("node:fs").rmSync(stopFile, { force: true }); } catch { /* none */ }
    setInterval(() => { if (require("node:fs").existsSync(stopFile)) { require("node:fs").rmSync(stopFile, { force: true }); console.log("Stop requested."); stop(); } }, 1000).unref();
    // A coordinated backup every 30 minutes as well, in case the process is killed.
    setInterval(() => { qaData.backup(qaDb, dirs, "periodic").catch((error) => console.error(`Periodic backup failed: ${error.message}`)); }, 30 * 60 * 1000).unref();
  }
  const express = require("express"),
    cors = require("cors");
  const app = express();
  app.use(cors({ origin: [origin, `http://127.0.0.1:${ports.web}`] }));
  app.use(express.json({ limit: "20mb" }));
  // Synthetic QA keeps gallery uploads on local disk instead of Cloudinary and
  // replaces Paystack with a local test checkout (no money, no network).
  const fs = require("node:fs"),
    os = require("node:os");
  // Media lives in the persistent data folder; ephemeral runs keep the older per-port temp folder.
  const mediaDir = dirs ? dirs.media : path.join(os.tmpdir(), `vowlink-qa-media-${ports.api}`);
  fs.mkdirSync(mediaDir, { recursive: true });
  app.use("/qa-media", express.static(mediaDir, { fallthrough: false }));
  require("../services/mediaStorage").setMediaStorage({
    async upload(dataUri) {
      const [, type, data] = /^data:(?:image|audio)\/(jpeg|png|webp|mpeg|mp4|ogg|wav);base64,(.+)$/.exec(
        dataUri,
      );
      const name = `${crypto.randomUUID()}.${{ jpeg: "jpg", mpeg: "mp3", mp4: "m4a" }[type] || type}`;
      fs.writeFileSync(path.join(mediaDir, name), Buffer.from(data, "base64"));
      return {
        url: `http://127.0.0.1:${ports.api}/qa-media/${name}`,
        storageId: name,
      };
    },
    async destroy(name) {
      fs.rmSync(path.join(mediaDir, path.basename(name)), { force: true });
    },
  });
  process.env.PAYSTACK_SECRET_KEY = `sk_test_synthetic_qa_${crypto.randomBytes(6).toString("hex")}`;
  const qaCheckouts = new Map();
  const escape = (value) =>
    String(value).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const transaction = (reference) => {
    const c = qaCheckouts.get(reference);
    return {
      id: Date.now(),
      reference,
      status: c.outcome,
      amount: c.amount,
      currency: "NGN",
      domain: "test",
      paid_at: c.outcome === "success" ? new Date().toISOString() : null,
      customer: { email: c.email },
      metadata: c.metadata,
      gateway_response:
        c.outcome === "failed"
          ? "Declined (synthetic)"
          : "Approved (synthetic)",
      // Online cash gifts (December 2026): the split shape a real Paystack test split returned,
      // with "Pass fees to customers" on: the guest pays the request plus Paystack's fee, the
      // couple's subaccount gets the gift and VowLink keeps the flat transaction charge.
      ...(c.split ? (() => {
        let total = Math.floor((c.amount * 1000 + 984) / 985);
        if (total >= 250000) total = Math.floor(((c.amount + 10000) * 1000 + 984) / 985);
        const fee = Math.min(total - c.amount, 200000);
        return {
          amount: c.amount + fee, requested_amount: c.amount, fees: fee, channel: "card",
          subaccount: { subaccount_code: c.split.subaccount },
          fees_split: { paystack: fee, integration: String(c.split.transactionCharge), subaccount: c.amount - c.split.transactionCharge,
            params: { bearer: "customer", transaction_charge: String(c.split.transactionCharge), percentage_charge: "5" } },
        };
      })() : {}),
    };
  };
  // Synthetic payout accounts use Paystack's published test bank details only.
  const qaBanks = [{ name: "Zenith Bank", code: "057", active: true, currency: "NGN" }, { name: "Access Bank", code: "044", active: true, currency: "NGN" }, { name: "First Bank of Nigeria", code: "011", active: true, currency: "NGN" }];
  const qaSubaccounts = new Map();
  require("../services/paystackClient").setPaystackAdapter({
    configured: () => true,
    mode: () => "test",
    secret: () => process.env.PAYSTACK_SECRET_KEY,
    async initialize({ email, amount, reference, metadata, callbackUrl, split }) {
      qaCheckouts.set(reference, {
        email,
        amount,
        metadata,
        split,
        callbackUrl: callbackUrl.replace(/^https?:\/\/[^/]+/, origin),
        outcome: "abandoned",
      });
      return {
        authorizationUrl: `http://127.0.0.1:${ports.api}/qa-paystack/${reference}`,
        accessCode: "synthetic",
      };
    },
    async verify(reference) {
      if (!qaCheckouts.has(reference))
        throw Object.assign(new Error("Unknown reference"), { status: 404 });
      return transaction(reference);
    },
    async refunds() { return []; },
    async listBanks() { return qaBanks; },
    async resolveAccount({ accountNumber, bankCode }) {
      if (accountNumber !== "0000000000" || !qaBanks.some((bank) => bank.code === bankCode))
        throw Object.assign(new Error("Could not resolve account name. Use the test account 0000000000."), { status: 422 });
      return { account_number: accountNumber, account_name: "QA TEST COUPLE" };
    },
    async createSubaccount(input) { const code = `ACCT_qasynthetic${qaSubaccounts.size + 1}`; qaSubaccounts.set(code, input); return { subaccount_code: code, is_verified: false }; },
    async updateSubaccount(code, input) { qaSubaccounts.set(code, { ...qaSubaccounts.get(code), ...input }); return { subaccount_code: code, is_verified: false }; },
    async fetchSubaccount(code) { return { subaccount_code: code, is_verified: false }; },
  });
  app.get("/qa-paystack/:reference", (req, res) => {
    const c = qaCheckouts.get(req.params.reference);
    if (!c) return res.status(404).send("Unknown synthetic checkout.");
    const ref = escape(req.params.reference);
    res.send(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>Synthetic test checkout</title><body style="font:16px system-ui;max-width:440px;margin:40px auto;padding:0 20px;color:#203047">
<p style="background:#fff1c6;padding:10px 14px;border-radius:8px"><b>Local test checkout.</b> Simulates Paystack test mode. No money moves and nothing leaves this computer.</p>
<h1>Pay ₦${(transaction(req.params.reference).amount / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 })}</h1><p>${escape(c.email)} · ${c.metadata.paymentType === "cash_gift" ? `Cash gift, split to ${escape(c.split.subaccount)}` : c.metadata.packId ? escape(c.metadata.packId.replace("whatsapp_", "") + " WhatsApp sends") : escape(c.metadata.tier) + " plan"}</p>
${["success", "failed", "ongoing"].map((o) => `<form method=post action="/qa-paystack/${ref}/${o}"><button style="width:100%;padding:14px;margin:6px 0;font-size:16px">${{ success: "Pay successfully", failed: "Decline payment", ongoing: "Leave payment processing" }[o]}</button></form>`).join("")}</body>`);
  });
  app.post("/qa-paystack/:reference/:outcome", async (req, res) => {
    const c = qaCheckouts.get(req.params.reference);
    if (!c || !["success", "failed", "ongoing"].includes(req.params.outcome))
      return res.status(404).send("Unknown synthetic checkout.");
    c.outcome = req.params.outcome;
    if (c.outcome === "success") {
      // Deliver a signed webhook through the real legacy webhook route, as Paystack would.
      const body = {
        event: "charge.success",
        data: transaction(req.params.reference),
      };
      const signature = crypto
        .createHmac("sha512", process.env.PAYSTACK_SECRET_KEY)
        .update(JSON.stringify(body))
        .digest("hex");
      await new Promise((resolve) => {
        const r = require("node:http").request(
          {
            host: "127.0.0.1",
            port: ports.api,
            path: "/api/auth/paystack/webhook",
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-paystack-signature": signature,
            },
          },
          (response) => {
            response.resume();
            response.on("end", resolve);
          },
        );
        r.on("error", resolve);
        r.end(JSON.stringify(body));
      });
    }
    res.redirect(
      303,
      `${c.callbackUrl}?trxref=${encodeURIComponent(req.params.reference)}&reference=${encodeURIComponent(req.params.reference)}`,
    );
  });
  app.use("/api/accounts", require("../routes/accountRoutes"));
  app.use("/api/events", require("../routes/eventRoutes"));
  process.env.EVENT_WORKSPACE_INVITATIONS_ENABLED = "true";
  process.env.VENDOR_MARKETPLACE_ENABLED = "true";
  // Lifecycle jobs preview only; irreversible removal stays off (Milestone 6).
  process.env.EVENT_LIFECYCLE_JOBS = "dry_run";
  app.use("/api/public-events", require("../routes/publicEventRoutes"));
  // Online cash gifts (December 2026), on for local QA only: the synthetic Paystack above.
  process.env.ONLINE_GIFTS_ENABLED = "true";
  app.use("/api/gifts", require("../routes/giftRoutes"));
  const vendorRoutes = require("../routes/vendorRoutes");
  app.use("/api/vendors", vendorRoutes.own);
  app.use("/api/marketplace", vendorRoutes.pub);
  app.use("/api/vendor-admin", vendorRoutes.review);
  // Super Admin control centre (Milestone 5).
  const adminRoutes = require("../routes/adminRoutes");
  app.use("/api/admin", adminRoutes.admin);
  app.use("/api/notifications", adminRoutes.notifications);
  app.use("/api/reports", adminRoutes.reports);
  app.use(
    "/api",
    require("../middleware/legacyEventBoundary").legacyEventBoundary,
  );
  // Original wedding Super Admin page (kept working): couples, plans, site traffic.
  app.use("/api/super-admin", require("../routes/superAdminRoutes"));
  app.use("/api/analytics", require("../routes/analyticsRoutes"));
  // Real legacy public RSVP is safe only with every email side effect stubbed.
  // External networking remains blocked; payments/messaging mutations are absent.
  const email = require("../utils/email");
  for (const name of [
    "sendRsvpCoupleAlert",
    "sendRsvpGuestConfirmation",
    "sendRsvpLimitReachedAlert",
  ])
    email[name] = async () => {};
  app.use((req, res, next) => {
    const auth =
      (req.method === "POST" &&
        /^\/api\/auth\/(login|refresh|signup|paystack\/webhook)$/.test(
          req.path,
        )) ||
      (req.method === "GET" &&
        ["/api/auth/me", "/api/auth/registry/gifts"].includes(req.path));
    const dashboardRead =
      req.method === "GET" &&
      [
        "/api/invitations",
        "/api/rsvps",
        "/api/whatsapp/reminders/history",
      ].includes(req.path);
    const publicInvitation =
      req.method === "GET" &&
      /^\/api\/invitations\/slug\/[^/]+(?:\/wishes)?$/.test(req.path);
    const publicRsvp = req.method === "POST" && req.path === "/api/rsvps";
    // The shared design library on the original wedding dashboard (December 2026).
    const designLibrary = /^\/api\/auth\/invite-design(?:\/photo)?$/.test(req.path) && ["GET", "PUT", "DELETE"].includes(req.method);
    // Original dashboard settings, the Slideshow of Memories and guest-link edits (19 December 2026).
    const originalSettings =
      (req.path === "/api/auth/me" && req.method === "PUT") ||
      (req.path === "/api/auth/gallery-photo" && ["DELETE", "POST"].includes(req.method)) ||
      (["/api/auth/media", "/api/auth/upload"].includes(req.path) && req.method === "POST") ||
      (/^\/api\/invitations\/[a-f0-9]{24}$/.test(req.path) && ["PUT", "DELETE"].includes(req.method));
    // Original wedding check-in: guest passes, usher staff mode and the couple's check-in mode.
    const originalCheckIn = /^\/api\/invitations\/check-in\//.test(req.path) && ["GET", "POST", "PATCH"].includes(req.method);
    // Wishes moderation, bulk import review and postpone/cancel (19 December 2026).
    const originalParity = (/^\/api\/invitations\/wishes(?:\/settings|\/[a-f0-9]{24})?$/.test(req.path) && ["GET", "PUT", "PATCH"].includes(req.method))
      || (req.path === "/api/invitations/bulk" && req.method === "POST")
      || (req.path === "/api/auth/wedding-status" && req.method === "PUT");
    // Guest capacity and check-in on the original dashboard (20 December 2026): adding one guest
    // link, the usher PIN and the couple's check-in reset are counted and checked on the server.
    const originalGuests = (req.path === "/api/invitations" && req.method === "POST")
      || (req.path === "/api/auth/check-in-pin" && ["GET", "PUT", "DELETE"].includes(req.method))
      || (/^\/api\/invitations\/[a-f0-9]{24}\/check-in\/reset$/.test(req.path) && req.method === "PATCH");
    return auth || dashboardRead || publicInvitation || publicRsvp || designLibrary || originalSettings || originalCheckIn || originalParity || originalGuests
      ? next()
      : res.sendStatus(404);
  });
  app.use("/api/auth", require("../routes/authRoutes"));
  app.use("/api/invitations", require("../routes/invitationRoutes"));
  app.use("/api/rsvps", require("../routes/rsvpRoutes"));
  app.use("/api/whatsapp", require("../routes/whatsappRoutes"));
  server = await new Promise((resolve, reject) => {
    const listener = app.listen(checkOnly ? 0 : ports.api, "127.0.0.1", () =>
      resolve(listener),
    );
    listener.once("error", reject);
  });
  const bcrypt = require("bcryptjs");
  const User = require("../models/User");
  const password = await bcrypt.hash("EventsLocalOnly123!", 10);
  // Seed synthetic data only into an empty database: a persistent one keeps what is there.
  if (seeded) console.log("Keeping the existing QA data (not re-seeded).");
  if (!seeded) {
  const legacy = await User.create({
    email: "legacy-events-qa@example.test",
    password,
    partner1Name: "Legacy",
    partner2Name: "Wedding",
    tier: "pro",
    weddingDate: new Date("2031-06-01"),
    venue: "Synthetic venue",
    venueName: "Synthetic venue",
  });
  await require("../models/Invitation").create({
    userId: legacy._id,
    guestName: "Synthetic legacy guest",
    slug: "synthetic-legacy-qa",
    greeting: "Dear guest",
    customMessage: "Join our synthetic celebration.",
    allowedGuests: 3,
  });
  const owner = await User.create({
    email: "journey-qa@example.test",
    password,
    displayName: "Synthetic Event Owner",
    accountMode: "events",
  });
  const Workspace = require("../models/EventWorkspace");
  for (const type of ["wedding", "birthday"]) {
    const event = await Workspace.create({
      ownerUserId: owner._id,
      type,
      setupState: "ready",
      shared: {
        title: `Synthetic ${type}`,
        eventDate: "2031-07-02",
        timezone: "Europe/London",
        locationState: "to_be_announced",
      },
      [type]:
        type === "wedding"
          ? { partner1Name: "Alex", partner2Name: "Sam" }
          : { honoreeName: "Robin", organizerName: "Pat" },
      invitationSettings: {
        template: type === "wedding" ? "floral" : "minimalist",
        accent: "#96702e",
        message: "Celebrate with us.",
        published: true,
      },
    });
    // Seeded as already paid (wedding Pro, birthday Plus) with the same records a verified checkout creates.
    const tier = type === "wedding" ? "pro" : "plus",
      reference = `vowlink-event-${crypto.randomUUID()}`;
    const purchase = await require("../models/EventPurchase").create({
      workspaceId: event._id,
      userId: owner._id,
      tier,
      amountKobo: require("../utils/planPricing").PLAN_PRICES_NGN[tier] * 100,
      currency: "NGN",
      pricingVersion: "synthetic-qa-seed",
      reference,
      email: owner.email,
      status: "success",
      paidAt: new Date(),
      activatedVia: "verify",
    });
    await require("../models/EventEntitlement").create({
      workspaceId: event._id,
      userId: owner._id,
      tier,
      purchaseId: purchase._id,
      reference,
      pricingVersion: "synthetic-qa-seed",
      activatedAt: new Date(),
    });
    const service = require("../services/workspaceInvitations");
    const guest = await service.createGuest(
      owner._id,
      event._id,
      crypto.randomUUID(),
      {
        guestName: "Synthetic guest with a comfortably long name",
        allowedGuests: 3,
        category: "Friend",
      },
    );
    // Phase 4B fixtures: schedule, FAQ, moderated wish wall, one confirmed guest and an usher PIN.
    const confirmed = await service.createGuest(
      owner._id,
      event._id,
      crypto.randomUUID(),
      {
        guestName:
          type === "wedding"
            ? "Confirmed wedding guest"
            : "Confirmed party guest",
        allowedGuests: 2,
        category: "Family",
      },
    );
    event.schedule =
      type === "wedding"
        ? [
            {
              title: "Church ceremony",
              startTime: "10:00",
              endTime: "11:30",
              location: "Synthetic chapel",
              description: "Please be seated by 9:45.",
            },
            {
              title: "Reception",
              startTime: "13:00",
              location: "Synthetic hall",
            },
          ]
        : [
            { title: "Guests arrive", startTime: "15:00" },
            {
              title: "Cake and candles",
              startTime: "16:30",
              description: "Bring your loudest singing voice.",
            },
          ];
    event.faq = {
      enabled: true,
      items: [
        {
          question: "Is there parking?",
          answer: "Yes. Synthetic parking is available on site.",
        },
      ],
    };
    event.wishes = { enabled: true, requireApproval: true };
    await event.save();
    await service.respond(confirmed.token, {
      guestName: "Confirmed guest",
      phone: "07000000001",
      attending: "Yes",
      numberOfGuests: 2,
      message:
        type === "wedding"
          ? "Congratulations to you both!"
          : "Happy birthday, Robin!",
    });
    await require("../services/workspaceCheckIn").setPin(
      String(owner._id),
      String(event._id),
      "246810",
    );
    const entry =
      await require("../services/workspaceCheckIn").ensureCheckInToken(
        await require("../models/WorkspaceInvitation").findById(confirmed.id),
      );
    console.log(
      `${type}: ${origin}/events/${event._id} | Invitation: ${origin}/event-invite/${guest.token}`,
    );
    console.log(
      `${type} confirmed guest: ${origin}/event-invite/${confirmed.token} | Entry QR: ${origin}/event-check-in/${entry} | Usher PIN 246810 | Staff: ${origin}/event-check-in/staff?event=${event._id}`,
    );
  }
  // Unpaid events for the plan → checkout → publish journey.
  for (const type of ["wedding", "birthday"]) {
    const unpaid = await Workspace.create({
      ownerUserId: owner._id,
      type,
      setupState: "ready",
      shared: {
        title: `Unpaid ${type} (checkout demo)`,
        eventDate: "2031-09-12",
        timezone: "Africa/Lagos",
        locationState: "to_be_announced",
      },
      [type]:
        type === "wedding"
          ? { partner1Name: "Kemi", partner2Name: "Dayo" }
          : { honoreeName: "Tolu", organizerName: "Bisi" },
      invitationSettings: {
        template: "floral",
        accent: "#96702e",
        message: "We would love you to join us.",
        published: false,
      },
    });
    for (const name of ["Aunty Ronke", "Chidi and family", "Grace"])
      await require("../services/workspaceInvitations").createGuest(
        owner._id,
        unpaid._id,
        crypto.randomUUID(),
        { guestName: name, allowedGuests: 2, category: "Family" },
      );
    console.log(`unpaid ${type}: ${origin}/events/${unpaid._id}/plan`);
  }
  // Universal categories: a hybrid conference and a named custom event (drafts and ready).
  const conference = await Workspace.create({
    ownerUserId: owner._id,
    type: "conference",
    setupState: "ready",
    shared: {
      title: "Lagos Product Summit 2031",
      eventDate: "2031-10-14",
      timezone: "Africa/Lagos",
      locationState: "specified",
      locationName: "Landmark Centre, Victoria Island",
      format: "hybrid",
      onlineUrl: "https://meet.example.com/summit",
      description: "A day of talks and demos for product teams.",
    },
    host: { hostName: "Synthetic Product Co." },
    invitationSettings: {
      template: "minimalist",
      accent: "#1f3a5f",
      message: "Join us for a day of ideas.",
      published: false,
    },
  });
  for (const [name, size] of [
    ["Speaker team", 4],
    ["Partner guests", 6],
  ])
    await require("../services/workspaceInvitations").createGuest(
      owner._id,
      conference._id,
      crypto.randomUUID(),
      { guestName: name, allowedGuests: size, category: "Colleague" },
    );
  console.log(`conference: ${origin}/events/${conference._id}`);
  const reunion = await Workspace.create({
    ownerUserId: owner._id,
    type: "custom",
    setupState: "draft",
    shared: { title: "Class of 2016 reunion" },
    host: { customCategory: "Class reunion" },
  });
  console.log(`custom draft: ${origin}/events/${reunion._id}/setup`);
  // Vendor marketplace (Milestone 4): a synthetic Super Admin reviewer and three listed sample vendors.
  // Synthetic platform staff (Milestone 5): one Super Admin and one Support agent with read-only access.
  await User.create({
    email: "vendor-admin-qa@example.test",
    password,
    displayName: "Synthetic Super Admin",
    role: "admin",
    accountMode: "events",
    adminRoles: ["super_admin"],
  });
  await User.create({
    email: "support-qa@example.test",
    password,
    displayName: "Synthetic Support Agent",
    role: "admin",
    accountMode: "events",
    adminRoles: ["support"],
  });
  const zlib = require("node:zlib");
  const png = (w, h, [r, g, b]) => {
    // solid-colour PNG with a soft diagonal band, generated locally
    const rows = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const o = y * (w * 3 + 1) + 1 + x * 3,
          k = 1 - (0.18 * Math.abs(((x + y) % 240) - 120)) / 120;
        rows[o] = r * k;
        rows[o + 1] = g * k;
        rows[o + 2] = b * k;
      }
    const chunk = (type, data) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length);
      const body = Buffer.concat([Buffer.from(type), data]);
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(zlib.crc32(body));
      return Buffer.concat([len, body, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    return `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]).toString("base64")}`;
  };
  const storage = require("../services/mediaStorage").mediaStorage();
  const samples = [
    {
      name: "Golden Hour Studios",
      tagline: "Warm, candid wedding and party photography",
      categories: ["photography_video"],
      city: "Lagos",
      areas: ["Abuja", "Ibadan"],
      from: 350000,
      colour: [176, 132, 74],
      verified: true,
      services: ["Photography", "Videography", "Drone coverage"],
      packages: [
        {
          name: "Half day",
          priceNgn: 350000,
          includes: ["6 hours", "200 edited photos"],
        },
        {
          name: "Full day",
          priceNgn: 650000,
          includes: ["12 hours", "Highlight film"],
        },
      ],
    },
    {
      name: "Ada's Kitchen",
      tagline: "Party jollof, small chops and buffets for 50 to 1,000 guests",
      categories: ["catering"],
      city: "Abuja",
      areas: ["Lagos"],
      from: 4500,
      colour: [168, 82, 54],
      verified: false,
      services: ["Buffet", "Small chops", "Drinks service"],
      packages: [
        {
          name: "Small chops tray",
          priceNgn: 4500,
          description: "Per guest",
          includes: ["Puff-puff", "Samosa", "Spring rolls"],
        },
      ],
    },
    {
      name: "Bloom & Lace Decor",
      tagline: "Floral design and stage styling",
      categories: ["decor"],
      city: "Port Harcourt",
      areas: ["Lagos", "Enugu"],
      from: 800000,
      colour: [118, 96, 140],
      verified: true,
      services: ["Event decor", "Floral design", "Lighting"],
      packages: [],
    },
  ];
  for (const [index, sample] of samples.entries()) {
    const seller = await User.create({
      email: `vendor-sample-${index + 1}@example.test`,
      password,
      displayName: sample.name,
      accountMode: "events",
    });
    const images = [];
    for (let i = 0; i < 3; i++)
      images.push({
        ...(await storage.upload(
          png(
            480,
            320,
            sample.colour.map((c) => Math.min(255, c + i * 22)),
          ),
          { folder: "vowlink/vendors" },
        )),
        caption: "",
      });
    const now = new Date(),
      until = new Date(now.getTime() + 30 * 86400000);
    await require("../models/VendorProfile").create({
      userId: seller._id,
      slug: `${sample.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/-$/, "")}-qa`,
      status: "approved",
      businessName: sample.name,
      tagline: sample.tagline,
      description: `${sample.tagline}. Synthetic sample vendor for local testing only; not a real business.`,
      categories: sample.categories,
      services: sample.services,
      primaryCity: sample.city,
      serviceAreas: sample.areas,
      priceFromNgn: sample.from,
      contacts: {
        publicEmail: seller.email,
        phone: "2348000000000",
        whatsapp: "2348000000000",
      },
      socials: { instagram: "vowlink.sample" },
      cover: images[0],
      portfolio: images,
      packages: sample.packages,
      verification: { verifiedAt: sample.verified ? now : null },
      review: { submittedAt: now, reviewedAt: now, approvedAt: now },
      listing: { paidThrough: until, visibleUntil: until },
    });
  }
  console.log(
    `Vendors: ${origin}/vendors | Reviewer: vendor-admin-qa@example.test / EventsLocalOnly123! at ${origin}/vendor-review`,
  );
  // Synthetic admin data (Milestone 5): extra organizers, payments, reports and notifications.
  await require("./admin-qa-seed.cjs").seed({ password });
  // Synthetic lifecycle data (Milestone 6): events at every stage for the retention preview.
  await require("./lifecycle-qa-seed.cjs").seed({ password });
  console.log(
    `Super Admin: ${origin}/super-admin | vendor-admin-qa@example.test (Super Admin), support-qa@example.test (Support, read-only) / EventsLocalOnly123!`,
  );
  await qaDb.collection("qa_meta").updateOne({ _id: "seed" }, { $setOnInsert: { at: new Date() } }, { upsert: true });
  }
  await Promise.all([User.init(), require("../models/EventWorkspace").init()]);
  console.log(
    "Synthetic onboarding API and replica set ready; no external providers configured.",
  );
  if (checkOnly) {
    await stop();
    return;
  }
  // The built-site check serves its own compiled copy instead of the dev server.
  if (args.includes("--no-web")) return;
  vite = spawn(
    process.execPath,
    [
      path.resolve(__dirname, "../../client/node_modules/vite/bin/vite.js"),
      "--host",
      "127.0.0.1",
      "--port",
      String(ports.web),
      "--strictPort",
    ],
    {
      cwd: path.resolve(__dirname, "../../client"),
      windowsHide: true,
      stdio: "inherit",
      env: {
        ...process.env,
        VITE_API_URL: `http://127.0.0.1:${ports.api}/api`,
        VITE_GOOGLE_MAPS_API_KEY: "",
        VITE_VENDOR_MARKETPLACE_ENABLED: "true",
      },
    },
  );
  vite.once("error", () => stop(1));
  if (pidFile) require("node:fs").writeFileSync(pidFile, JSON.stringify({ harness: process.pid, web: vite.pid }));
  console.log(`Signup: ${origin}/signup | Resume: ${origin}/events`);
  console.log(
    `Legacy: ${origin}/invite/synthetic-legacy-qa | Login: legacy-events-qa@example.test / EventsLocalOnly123!`,
  );
  console.log(
    "Workspace login: journey-qa@example.test / EventsLocalOnly123! (synthetic accounts only; no paid services)",
  );
  console.log(
    dirs ? "Data persists across restarts. Ctrl+C stops QA processes and takes a backup." : "Fresh temporary data on every launch. Ctrl+C stops QA processes.",
  );
}
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => stop());
main().catch((error) => {
  console.error(error.message);
  stop(1);
});
