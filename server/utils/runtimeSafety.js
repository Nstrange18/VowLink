// Guards that keep development and staging from touching real customers.
// Production is identified only by NODE_ENV=production; anything else is treated as non-production.

const isProduction = () => process.env.NODE_ENV === "production";

const flag = (value) => {
  const text = String(value ?? "").trim().toLowerCase();
  if (["true", "1", "yes", "on"].includes(text)) return true;
  if (["false", "0", "no", "off"].includes(text)) return false;
  return null;
};

// Scheduled customer emails (wedding-day congratulations). On in production by default,
// off everywhere else unless ENABLE_SCHEDULED_EMAILS=true is set on purpose.
const scheduledEmailsEnabled = () => flag(process.env.ENABLE_SCHEDULED_EMAILS) ?? isProduction();

// EMAIL_DELIVERY: "live" sends to anyone, "allowlist" only to EMAIL_ALLOWLIST, "log" sends nothing.
// Defaults to live in production and log elsewhere.
const DELIVERY_MODES = ["live", "allowlist", "log"];
const emailDeliveryMode = () => {
  const mode = String(process.env.EMAIL_DELIVERY ?? "").trim().toLowerCase();
  if (DELIVERY_MODES.includes(mode)) return mode;
  return isProduction() ? "live" : "log";
};

// EMAIL_ALLOWLIST: comma-separated addresses or "@domain" entries.
const isAllowlisted = (address) => {
  const email = String(address ?? "").trim().toLowerCase();
  if (!email.includes("@")) return false;
  return String(process.env.EMAIL_ALLOWLIST ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
    .some((entry) => (entry.startsWith("@") ? email.endsWith(entry) : email === entry));
};

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1", "[::1]"];

// Host names only (never credentials) from a MongoDB URI.
const mongoHosts = (uri) => {
  const match = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/i.exec(String(uri ?? "").trim());
  if (!match) return [];
  return match[1].split(",").map((host) => host.trim().toLowerCase().replace(/:\d+$/, "")).filter(Boolean);
};
const isLocalMongoUri = (uri) => {
  const hosts = mongoHosts(uri);
  return hosts.length > 0 && !/^mongodb\+srv:/i.test(String(uri).trim()) && hosts.every((host) => LOCAL_HOSTS.includes(host));
};

// Refuse to start outside production with live payment keys or a remote database,
// so a laptop can never charge real cards or write to the live database by accident.
const assertSafeRuntime = () => {
  if (isProduction()) return;
  const problems = [];
  if (/^sk_live_/i.test(String(process.env.PAYSTACK_SECRET_KEY ?? "").trim())) {
    problems.push("PAYSTACK_SECRET_KEY is a live key (sk_live_). Use an sk_test_ key outside production.");
  }
  if (process.env.MONGO_URI && !isLocalMongoUri(process.env.MONGO_URI) && flag(process.env.ALLOW_REMOTE_DEV_DATABASE) !== true) {
    problems.push("MONGO_URI points at a remote database. Use a local MongoDB, or set ALLOW_REMOTE_DEV_DATABASE=true only for a separate development cluster.");
  }
  if (problems.length) {
    const error = new Error(`[SAFETY] Refusing to start outside production (NODE_ENV=${process.env.NODE_ENV || "unset"}).\n- ${problems.join("\n- ")}`);
    error.code = "UNSAFE_NON_PRODUCTION_CONFIG";
    throw error;
  }
};

// Mock "MOCK-" payments and the free /api/auth/upgrade shortcut. Allowed only when all three hold:
// NODE_ENV=development, ALLOW_DEV_PAYMENT_BYPASS=true, and the connected database is on this machine.
const devPaymentBypassAllowed = (connectedHost) =>
  process.env.NODE_ENV === "development" &&
  flag(process.env.ALLOW_DEV_PAYMENT_BYPASS) === true &&
  LOCAL_HOSTS.includes(String(connectedHost ?? "").trim().toLowerCase());

module.exports = { isProduction, scheduledEmailsEnabled, emailDeliveryMode, isAllowlisted, assertSafeRuntime, devPaymentBypassAllowed, isLocalMongoUri };
