// Force IPv4 DNS resolution — prevents ENETUNREACH on Render (IPv6 not available)
const dns = require("dns");
dns.setDefaultResultOrder("ipv4first");

// ── Load environment variables FIRST before any other requires ────────────────
const dotenv = require("dotenv");
dotenv.config();

// Stop early if a non-production server holds live payment keys.
require("./utils/runtimeSafety").assertSafeRuntime();

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");

const authRoutes = require("./routes/authRoutes");
const invitationRoutes = require("./routes/invitationRoutes");
const rsvpRoutes = require("./routes/rsvpRoutes");
const superAdminRoutes = require("./routes/superAdminRoutes");
const seatingRoutes = require("./routes/seatingRoutes");
const aiRoutes = require("./routes/aiRoutes");
const whatsappRoutes = require("./routes/whatsappRoutes");
const analyticsRoutes = require("./routes/analyticsRoutes");

const app = express();
app.set("trust proxy", 1);

const splitEnvList = (value) => String(value || "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const allowedOrigins = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5174",
  "https://vow-link556.vercel.app",
  "https://vowlink.co",
  "https://www.vowlink.co",
  process.env.CLIENT_URL,
  process.env.FRONTEND_URL,
  process.env.PUBLIC_SITE_URL,
  ...splitEnvList(process.env.FRONTEND_URLS),
  ...splitEnvList(process.env.ALLOWED_ORIGINS),
].filter(Boolean).map((origin) => String(origin).replace(/\/+$/, "")));

const isAllowedOrigin = (origin) => {
  if (!origin) return true;

  const normalizedOrigin = origin.replace(/\/+$/, "");
  if (allowedOrigins.has(normalizedOrigin)) return true;

  try {
    const { hostname, protocol } = new URL(normalizedOrigin);
    const isLocalhost = hostname === "localhost" || hostname === "127.0.0.1";
    const isVercelPreview = protocol === "https:" && hostname.endsWith(".vercel.app");
    const isVowLinkDomain = protocol === "https:" && (hostname === "vowlink.co" || hostname === "www.vowlink.co");

    return isLocalhost || isVercelPreview || isVowLinkDomain;
  } catch {
    return false;
  }
};

const corsOptions = {
  origin(origin, callback) {
    if (isAllowedOrigin(origin)) {
      return callback(null, true);
    }
    return callback(new Error(`CORS blocked origin: ${origin}`));
  },
  credentials: true,
  optionsSuccessStatus: 204,
};

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (isAllowedOrigin(origin)) {
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      req.headers["access-control-request-headers"] || "Content-Type, Authorization"
    );
  }

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  return next();
});

app.use(cors(corsOptions));
app.options(/.*/, cors(corsOptions));
// Guest-facing endpoints (RSVP, registration, check-in) take small forms only, so an
// anonymous caller cannot make the server parse a large body.
app.use("/api/public-events", express.json({ limit: "64kb" }));
app.use(express.json({
  limit: "50mb",
  verify: (req, res, buf) => {
    req.rawBody = Buffer.from(buf);
  },
}));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

app.get("/", (req, res) => {
  res.send("Wedding invitation API is running");
});

app.use("/api/accounts", require("./routes/accountRoutes"));
app.use("/api/events", require("./routes/eventRoutes"));
app.use("/api/public-events", require("./routes/publicEventRoutes"));
// Online cash gifts (December 2026): off unless ONLINE_GIFTS_ENABLED=true.
app.use("/api/gifts", require("./routes/giftRoutes"));
// Vendor marketplace (Milestone 4): same account token; mounted before the legacy boundary so event accounts can use it.
const vendorRoutes = require("./routes/vendorRoutes");
app.use("/api/vendors", vendorRoutes.own);
app.use("/api/marketplace", vendorRoutes.pub);
app.use("/api/vendor-admin", vendorRoutes.review);
// Super Admin control centre and in-app notifications (Milestone 5).
const adminRoutes = require("./routes/adminRoutes");
app.use("/api/admin", adminRoutes.admin);
app.use("/api/notifications", adminRoutes.notifications);
app.use("/api/reports", adminRoutes.reports);
app.use("/api", require("./middleware/legacyEventBoundary").legacyEventBoundary);
app.use("/api/auth", authRoutes);
app.use("/api/invitations", invitationRoutes);
app.use("/api/rsvps", rsvpRoutes);
app.use("/api/super-admin", superAdminRoutes);
app.use("/api/seating", seatingRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/whatsapp", whatsappRoutes);
app.use("/api/analytics", analyticsRoutes);

const PORT = process.env.PORT || 5000;

const { startWeddingDayScheduler } = require("./services/weddingDayEmails");
const { isProduction, isLocalMongoUri } = require("./utils/runtimeSafety");

// Connects once the database is reachable. A database started after the API
// (common locally) is picked up by the retry instead of leaving sign-in broken
// until the server is restarted.
let schedulerStarted = false;
const connected = (label) => {
  console.log(`MongoDB connected successfully (${label})`);
  // Wedding-day emails run only where scheduled emails are switched on (production by default).
  if (!schedulerStarted) { schedulerStarted = true; startWeddingDayScheduler(); require("./services/eventLifecycle").startLifecycleScheduler(); require("./services/giftPayments").startGiftCleanup(); require("./services/payoutAccounts").startVerificationChecks(); }
};
async function connectDatabase(attempt = 1) {
  try {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
    return connected(isLocalMongoUri(process.env.MONGO_URI) ? "local database" : "remote database");
  } catch (error) {
    console.log("MongoDB connection failed:", error.message);
  }
  // Production never falls back to another database; it keeps retrying its own.
  if (!isProduction() && attempt === 1) {
    try {
      console.log("Attempting local MongoDB fallback...");
      await mongoose.connect("mongodb://127.0.0.1:27017/vowlink", { serverSelectionTimeoutMS: 5000 });
      return connected("Local Fallback");
    } catch (localError) {
      console.log("Local MongoDB fallback failed:", localError.message);
    }
  }
  const delay = Math.min(30000, 5000 * attempt);
  console.log(`Server is running but the database is offline. Retrying in ${delay / 1000}s...`);
  setTimeout(() => connectDatabase(attempt + 1), delay).unref?.();
}

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  connectDatabase();
});
// Nodemon trigger comment - forced restart to reconnect to MongoDB Atlas (updated)
