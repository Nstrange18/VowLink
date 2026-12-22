// Delivery for event One-Send. Decides, in one place, whether a message may
// reach Meta at all:
//
// - Outside production (NODE_ENV !== "production") sends are simulated, even when
//   real WhatsApp credentials are present, unless the organizer turns on a local
//   live test (WHATSAPP_LIVE_TEST=true plus WHATSAPP_LIVE_TEST_NUMBERS). A live
//   test only ever sends to the listed numbers.
// - In production, live sends need the Cloud API credentials AND an operator
//   switching events on (WHATSAPP_EVENT_TEMPLATE_APPROVED=true). Until then
//   One-Send for events is unavailable and nothing is sent or charged.
//
// Events use the same approved template as weddings, vowlink_invitation. Its
// fixed text names no occasion: the event's own wording goes in invite_message.
const crypto = require("node:crypto");
const { isProduction } = require("./runtimeSafety");
const { DEFAULT_TEMPLATE_NAME, getInvitationHeaderImageUrl, getWhatsAppConfigStatus, normalizeWhatsAppPhone, postCloudMessage } = require("./whatsappCloud");

const DEFAULT_EVENT_TEMPLATE = DEFAULT_TEMPLATE_NAME;
const flag = (value) => ["true", "1", "yes", "on"].includes(String(value ?? "").trim().toLowerCase());

const eventTemplateStatus = () => {
  const name = String(process.env.WHATSAPP_EVENT_TEMPLATE_NAME || DEFAULT_EVENT_TEMPLATE).trim();
  return { name, languageCode: process.env.WHATSAPP_EVENT_TEMPLATE_LANGUAGE || "en", approved: flag(process.env.WHATSAPP_EVENT_TEMPLATE_APPROVED) };
};

// Template variables may not contain line breaks, tabs or long runs of spaces.
const oneLine = (value, limit) => String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
const guestParameter = (name) => oneLine(name, 120) || "Guest";
const messageParameter = (message) => oneLine(message, 800);

// The approved wording, for the in-app preview. Only the two variables change;
// everything else is fixed text in Meta, so keep this in step with the template.
const TEMPLATE_FOOTER = "Powered by VowLink";
const TEMPLATE_BUTTON = "Visit Invitation";
const templateText = ({ guestName, message }) =>
  `Hello ${guestParameter(guestName)}, ${messageParameter(message)}\n\nTap the button below to view your personal invitation and RSVP.`;

function buildEventTemplatePayload({ to, guestName, message, token, photoUrl }) {
  if (!/^[a-f0-9]{48}$/.test(String(token || ""))) throw new Error("Invalid guest invitation link.");
  if (!messageParameter(message)) throw new Error("The invitation message is empty.");
  const template = eventTemplateStatus();
  const { guestNameParameter, inviteMessageParameter } = getWhatsAppConfigStatus();
  return {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: template.name,
      language: { code: template.languageCode },
      components: [
        { type: "header", parameters: [{ type: "image", image: { link: getInvitationHeaderImageUrl(photoUrl) } }] },
        { type: "body", parameters: [
          { type: "text", parameter_name: guestNameParameter, text: guestParameter(guestName) },
          { type: "text", parameter_name: inviteMessageParameter, text: messageParameter(message) },
        ] },
        // The approved button is https://vowlink.co/invite/{{1}}. The site forwards
        // a 48-character event token from there to /event-invite/<token>.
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

// Local live test: outside production, real messages go out only when the organizer
// turns WHATSAPP_LIVE_TEST on and lists the numbers that may receive them. Any other
// guest is refused before anything is sent, and their credit is returned.
const liveTestNumbers = () => String(process.env.WHATSAPP_LIVE_TEST_NUMBERS || "").split(/[,;]+/)
  .map((value) => normalizeWhatsAppPhone(value)).filter(Boolean);
// It uses the template already approved for weddings, so the production-only
// WHATSAPP_EVENT_TEMPLATE_APPROVED switch is not needed here.
const liveTestReady = () => flag(process.env.WHATSAPP_LIVE_TEST) && liveTestNumbers().length > 0
  && getWhatsAppConfigStatus().configured;
const liveTestTransport = {
  mode: "live_test",
  async send(payload, sensitiveValues) {
    if (!liveTestNumbers().includes(normalizeWhatsAppPhone(payload.to)))
      throw Object.assign(new Error("Live test sends only to the numbers in WHATSAPP_LIVE_TEST_NUMBERS."), { providerRejected: true });
    return liveTransport.send(payload, sensitiveValues);
  },
};

let override = null;
// Tests replace the transport; passing null restores the default.
const setEventWhatsAppTransport = (transport) => { override = transport || null; };
function eventTransport() {
  if (override) return override;
  if (!isProduction()) return liveTestReady() ? liveTestTransport : simulatedTransport;
  return getWhatsAppConfigStatus().configured && eventTemplateStatus().approved ? liveTransport : null;
}
const transportMode = () => eventTransport()?.mode || "unavailable";

module.exports = { DEFAULT_EVENT_TEMPLATE, eventTemplateStatus, templateText, TEMPLATE_FOOTER, TEMPLATE_BUTTON, buildEventTemplatePayload, simulatedTransport, simulatedOutcome, liveTestNumbers, liveTestReady,
  setEventWhatsAppTransport, eventTransport, transportMode };
