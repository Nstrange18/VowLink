const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const VendorProfile = require("../models/VendorProfile");

// Read-only platform status for admins (Milestone 5). Shows whether each
// switch is on and whether each provider is configured, never the values of
// keys or secrets. Nothing here changes server configuration.
const configured = (...names) => names.every((n) => Boolean(String(process.env[n] || "").trim()));
const paystackMode = () => {
  const key = String(process.env.PAYSTACK_SECRET_KEY || "");
  return key.startsWith("sk_live_") ? "live" : key.startsWith("sk_test_") ? "test" : key ? "unknown" : "not_configured";
};

async function status() {
  const { emailDeliveryMode, scheduledEmailsEnabled, isProduction } = require("../utils/runtimeSafety");
  const { eventTemplateStatus, transportMode } = require("../utils/eventWhatsAppTransport");
  const { invitationsEnabled } = require("../utils/eventInvitationContracts");
  const { marketplaceEnabled } = require("../routes/vendorRoutes");
  const started = Date.now();
  let database = { state: "down" };
  try { await mongoose.connection.db.admin().ping(); database = { state: "up", name: mongoose.connection.name, latencyMs: Date.now() - started }; } catch (error) { database = { state: "down", error: "Ping failed" }; }
  const [missingCovers, notificationsToday] = await Promise.all([
    VendorProfile.countDocuments({ status: "approved", "cover.url": { $in: [null, ""] }, "portfolio.0": { $exists: false } }),
    Notification.countDocuments({ createdAt: { $gt: new Date(Date.now() - 24 * 60 * 60 * 1000) } }),
  ]);
  const template = eventTemplateStatus();
  let mode = "unavailable";
  try { mode = transportMode(); } catch { mode = "unavailable"; }
  return {
    environment: { nodeEnv: process.env.NODE_ENV || "development", production: isProduction(), commit: String(process.env.RENDER_GIT_COMMIT || "").slice(0, 7) || "local",
      uptimeMinutes: Math.round(process.uptime() / 60), node: process.version },
    database,
    flags: [
      { key: "EVENT_WORKSPACE_INVITATIONS_ENABLED", label: "Public publishing for new events", on: invitationsEnabled(), note: "Keep off in production until launch approval." },
      { key: "VENDOR_MARKETPLACE_ENABLED", label: "Vendor marketplace", on: marketplaceEnabled() },
      { key: "ENABLE_SCHEDULED_EMAILS", label: "Scheduled wedding-day emails", on: Boolean(scheduledEmailsEnabled()) },
      { key: "EMAIL_DELIVERY", label: "Email delivery mode", value: emailDeliveryMode() },
      { key: "EVENT_LIFECYCLE_JOBS", label: "Event lifecycle job", value: require("../utils/eventLifecycle").lifecycleJobMode(), note: "off, dry_run (report only) or apply (notices and reversible archiving)." },
      { key: "ALLOW_RETENTION_DELETION", label: "Irreversible retention cleanup", on: require("../utils/eventLifecycle").retentionDeletionAllowed(), note: "Always off in production. Not authorised yet." },
    ],
    providers: [
      { key: "paystack", label: "Paystack", configured: paystackMode() !== "not_configured", mode: paystackMode() },
      { key: "whatsapp", label: "WhatsApp Cloud API", configured: configured("WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"), mode },
      { key: "email", label: "Brevo email", configured: configured("BREVO_API_KEY") },
      { key: "media", label: "Cloudinary media storage", configured: configured("CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET") },
      { key: "ai", label: "AI writing assistant", configured: configured("OPENAI_API_KEY") || configured("AI_API_SECRET_KEY") },
    ],
    templates: {
      whatsapp: [{ name: template.name, language: template.languageCode, approved: template.approved, use: "Event invitations (One-Send)" }],
      email: ["Guest RSVP received", "RSVP confirmation", "Gift fund target reached", "Wedding-day greeting", "RSVP limit reached", "Password reset"].map((name) => ({ name, editable: false })),
      note: "Templates are maintained in code and in Meta Business Manager. Editing them here is not supported.",
    },
    media: { approvedVendorsWithoutPhotos: missingCovers, note: "Uploads go through the configured storage provider. Failed uploads are shown to the person uploading." },
    notifications: { createdLast24h: notificationsToday, delivery: "In-app only. Emails are logged locally and never sent from the notification system." },
    jobs: [
      { name: "Wedding-day emails", state: scheduledEmailsEnabled() ? "scheduled" : "off" },
      { name: "Vendor listing reminders", state: "manual", note: "Run from Notifications. Safe to run more than once." },
      { name: "Event archiving and retention notices", state: require("../utils/eventLifecycle").lifecycleJobMode(), note: "Archives events 30 days after they end (reversible) and warns organizers before each step. Run or preview it from Events." },
      { name: "Guest data and media removal", state: "dry_run", note: "Reported as due only. Nothing is deleted automatically, and production always refuses." },
    ],
  };
}

module.exports = { status };
