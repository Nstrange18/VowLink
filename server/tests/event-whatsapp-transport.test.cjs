// Event One-Send delivery gate: live Meta sends are impossible outside
// production and need an approved event template in production.
const ENV = { ...process.env };
afterEach(() => { process.env = { ...ENV }; jest.resetModules(); });
const load = () => require("../utils/eventWhatsAppTransport");
const live = { WHATSAPP_PHONE_NUMBER_ID: "1", WHATSAPP_BUSINESS_ACCOUNT_ID: "2", WHATSAPP_ACCESS_TOKEN: "synthetic" };

test.each(["development", "test", "staging", undefined])("NODE_ENV=%s is always simulated, even with credentials and approval", (env) => {
  Object.assign(process.env, live, { WHATSAPP_EVENT_TEMPLATE_APPROVED: "true" });
  if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env;
  expect(load().transportMode()).toBe("simulated");
});
test("production without an approved event template is unavailable", () => {
  Object.assign(process.env, live, { NODE_ENV: "production" });
  delete process.env.WHATSAPP_EVENT_TEMPLATE_APPROVED;
  expect(load().transportMode()).toBe("unavailable");
});
test("production with credentials and an approved template is live", () => {
  Object.assign(process.env, live, { NODE_ENV: "production", WHATSAPP_EVENT_TEMPLATE_APPROVED: "true" });
  expect(load().transportMode()).toBe("live");
});
test("production without credentials is unavailable even if approved", () => {
  process.env.NODE_ENV = "production"; process.env.WHATSAPP_EVENT_TEMPLATE_APPROVED = "true";
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  expect(load().transportMode()).toBe("unavailable");
});
test("payload uses the event template, guest token button and a safe header image", () => {
  const { buildEventTemplatePayload } = load();
  const token = "a".repeat(48);
  const payload = buildEventTemplatePayload({ to: "2348031234567", guestName: "Ada", eventName: "Summit.", hostName: "Co.", details: "Monday", token, photoUrl: "http://127.0.0.1/x.png" });
  expect(payload.template.name).toBe("vowlink_event_invitation");
  expect(payload.template.components[0].parameters[0].image.link).toBe("https://vowlink.co/vowlink-logo.jpg");
  expect(payload.template.components[1].parameters.map((item) => item.text)).toEqual(["Ada", "Summit", "Co", "Monday"]);
  expect(payload.template.components[2].parameters[0].text).toBe(token);
  expect(() => buildEventTemplatePayload({ to: "1", token: "../../evil" })).toThrow("Invalid guest invitation link.");
});
test("strict phone validation", () => {
  const { checkPhone } = require("../services/eventWhatsApp");
  expect(checkPhone("08031234567")).toEqual({ phone: "2348031234567" });
  expect(checkPhone("+44 7700 900123")).toEqual({ phone: "447700900123" });
  expect(checkPhone("")).toEqual({ reason: "no_phone" });
  for (const bad of ["0123", "08221234567", "abc", "+234 803 123"]) expect(checkPhone(bad)).toEqual({ reason: "invalid_phone" });
});
