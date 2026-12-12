// Delivery for event One-Send. Decides, in one place, whether a message may
// reach Meta at all:
//
// - Outside production (NODE_ENV !== "production") sends are ALWAYS simulated,
//   even when real WhatsApp credentials are present in the environment. No code
//   path here can call graph.facebook.com on a laptop, in CI or in the QA
//   harness.
// - In production, live sends need the Cloud API credentials AND an event
//   template that an operator has marked approved by Meta
//   (WHATSAPP_EVENT_TEMPLATE_APPROVED=true). Until then One-Send for events is
//   unavailable and nothing is sent or charged.
//
// The legacy wedding template is never used for events: its body says
// "celebrate the wedding of" and its button only opens /invite/<slug> links.
const crypto = require("node:crypto");
const { isProduction } = require("./runtimeSafety");
const { getWhatsAppConfigStatus, postCloudMessage } = require("./whatsappCloud");

const DEFAULT_EVENT_TEMPLATE = "vowlink_event_invitation";
const LOGO_URL = "https://vowlink.co/vowlink-logo.jpg";
const flag = (value) => ["true", "1", "yes", "on"].includes(String(value ?? "").trim().toLowerCase());

const eventTemplateStatus = () => {
  const name = String(process.env.WHATSAPP_EVENT_TEMPLATE_NAME || DEFAULT_EVENT_TEMPLATE).trim();
  return { name, languageCode: process.env.WHATSAPP_EVENT_TEMPLATE_LANGUAGE || "en", approved: flag(process.env.WHATSAPP_EVENT_TEMPLATE_APPROVED) };
};

// Text of the proposed event-neutral template, used for the in-app preview and
// for the simulated transport. Keep in step with docs/whatsapp-one-send-milestone-3.md.
// Parameters cannot end the sentence twice ("Co.."), so trailing dots are trimmed.
const clean = (value) => String(value || "").replace(/[.\s]+$/, "");
const templateText = ({ guestName, eventName, hostName, details }) =>
  `Hello ${clean(guestName) || "Guest"}, you are invited to ${clean(eventName)}, hosted by ${clean(hostName)}.\n\n${clean(details)}\n\n` +
  "Tap the button below to view your personal invitation and reply. Reply STOP to stop invitations from VowLink.";

// Only public HTTPS images can be a template header; anything else uses the logo.
const headerImage = (photoUrl) => {
  try {
    const url = new URL(photoUrl);
    return url.protocol === "https:" && !url.username && !url.password && !["localhost", "127.0.0.1"].includes(url.hostname) ? url.href : LOGO_URL;
  } catch { return LOGO_URL; }
};

function buildEventTemplatePayload({ to, guestName, eventName, hostName, details, token, photoUrl }) {
  if (!/^[a-f0-9]{48}$/.test(String(token || ""))) throw new Error("Invalid guest invitation link.");
  const template = eventTemplateStatus();
  const text = (name, value) => ({ type: "text", parameter_name: name, text: clean(value).replace(/\s*\n\s*/g, " ").slice(0, 900) });
  return {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: template.name,
      language: { code: template.languageCode },
      components: [
        { type: "header", parameters: [{ type: "image", image: { link: headerImage(photoUrl) } }] },
        { type: "body", parameters: [text("guest_name", guestName || "Guest"), text("event_name", eventName), text("host_name", hostName), text("event_details", details)] },
        // Button URL base in the template: https://vowlink.co/event-invite/{{1}}
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: token }] },
      ],
    },
  };
}

// Simulated provider. Deterministic outcomes by the last four digits, so QA
// and tests can exercise every path without a network:
//   ...0000  provider rejects the message (definite failure, credit returned)
//   ...9999  no response (delivery unknown, credit held, never auto-resent)
//   ...1111  accepted, then reported undelivered (credit returned)
//   other    accepted, then sent and delivered; numbers ending in an even digit are also read
const simulatedOutcome = (to) => {
  const last4 = String(to).slice(-4);
  if (last4 === "0000") return "reject";
  if (last4 === "9999") return "timeout";
  if (last4 === "1111") return "undelivered";
  return Number(last4.slice(-1)) % 2 === 0 ? "read" : "delivered";
};
const simulatedTransport = {
  mode: "simulated",
  async send(payload) {
    const outcome = simulatedOutcome(payload.to);
    if (outcome === "reject") throw Object.assign(new Error("(#131026) Message undeliverable (simulated)."), { providerRejected: true });
    if (outcome === "timeout") throw Object.assign(new Error("Simulated provider timeout; delivery unknown."), { deliveryUnknown: true });
    const messageId = `wamid.SIMULATED.${crypto.randomBytes(12).toString("hex")}`;
    const steps = outcome === "undelivered" ? [["failed", 1600, "Message undeliverable (simulated)."]]
      : [["sent", 900], ["delivered", 2000], ...(outcome === "read" ? [["read", 3600]] : [])];
    return { messageId, statusPlan: steps.map(([status, delay, failureReason]) => ({ status, delay, failureReason: failureReason || "" })) };
  },
};
const liveTransport = {
  mode: "live",
  async send(payload, sensitiveValues) {
    let result;
    try { result = await postCloudMessage(payload, sensitiveValues); }
    catch (error) {
      if (!error.providerRejected) error.deliveryUnknown = true;
      throw error;
    }
    if (!result.messageId) throw Object.assign(new Error("Meta returned no message id; delivery unknown."), { deliveryUnknown: true });
    return { messageId: result.messageId, statusPlan: [] };
  },
};

let override = null;
// Tests replace the transport; passing null restores the default.
const setEventWhatsAppTransport = (transport) => { override = transport || null; };
function eventTransport() {
  if (override) return override;
  if (!isProduction()) return simulatedTransport;
  return getWhatsAppConfigStatus().configured && eventTemplateStatus().approved ? liveTransport : null;
}
const transportMode = () => eventTransport()?.mode || "unavailable";

module.exports = { DEFAULT_EVENT_TEMPLATE, eventTemplateStatus, templateText, buildEventTemplatePayload, simulatedTransport, simulatedOutcome,
  setEventWhatsAppTransport, eventTransport, transportMode };
