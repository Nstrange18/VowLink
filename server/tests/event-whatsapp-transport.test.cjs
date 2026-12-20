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
test("payload matches the approved vowlink_invitation template", () => {
  const { buildEventTemplatePayload, templateText } = load();
  const token = "a".repeat(48);
  const build = (extra) => buildEventTemplatePayload({ to: "2348031234567", guestName: "Ada", message: "you are invited\n\tto  the Summit.", token, ...extra });
  const { template } = build({ photoUrl: "http://127.0.0.1/x.png" });
  expect(template.name).toBe("vowlink_invitation");
  expect(template.language).toEqual({ code: "en" });
  expect(template.components).toEqual([
    { type: "header", parameters: [{ type: "image", image: { link: "https://vowlink.co/vowlink-logo.jpg" } }] },
    { type: "body", parameters: [
      { type: "text", parameter_name: "guest_name", text: "Ada" },
      { type: "text", parameter_name: "invite_message", text: "you are invited to the Summit." },
    ] },
    { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: token }] },
  ]);
  // WhatsApp only takes JPEG and PNG headers, so uploaded photos are converted.
  expect(build({ photoUrl: "https://res.cloudinary.com/x/image/upload/v1/a.webp" }).template.components[0].parameters[0].image.link).toContain("/upload/f_jpg");
  expect(() => build({ token: "../../evil" })).toThrow("Invalid guest invitation link.");
  expect(() => build({ message: " " })).toThrow("The invitation message is empty.");
  expect(templateText({ guestName: "Ada", message: "you are invited." })).toBe("Hello Ada, you are invited.\n\nTap the button below to view your personal invitation and RSVP.");
});
describe("invitation wording", () => {
  const { inviteMessage } = require("../services/eventWhatsApp");
  const shared = { title: "Ada at 30", eventDate: "2031-10-14", startTime: "18:00", locationState: "specified", locationName: "Landmark Centre" };
  const day = /on Tuesday,? 14 October 2031 at 6:00 PM\. Venue: Landmark Centre\.$/;
  test.each([
    ["wedding", { wedding: { partner1Name: "Ada", partner2Name: "Tobi" } }, "you are specially invited to celebrate the wedding of Ada and Tobi on "],
    ["birthday", { birthday: { honoreeName: "Ada", organizerName: "Bola" } }, "you are specially invited to celebrate the birthday of Ada on "],
    ["custom", { host: { hostName: "Nwuba Allen", customCategory: "Tech Event" } }, "you are specially invited to Ada at 30, hosted by Nwuba Allen on "],
    ["reunion", { host: { hostName: "" } }, "you are specially invited to Ada at 30 on "],
  ])("%s", (type, details, start) => {
    const text = inviteMessage({ type, shared, ...details });
    expect(text.startsWith(start)).toBe(true);
    expect(text).toMatch(day);
    if (type !== "wedding") expect(text).not.toMatch(/wedding|couple/i);
  });
  test("online events and events without a date or venue", () => {
    expect(inviteMessage({ type: "seminar", shared: { title: "Career talk.", format: "virtual" } })).toBe("you are specially invited to Career talk. This is an online event.");
    expect(inviteMessage({ type: "party", shared: { title: "House party", locationState: "tba" } })).toBe("you are specially invited to House party. Venue to be announced.");
  });
});
test("strict phone validation", () => {
  const { checkPhone } = require("../services/eventWhatsApp");
  expect(checkPhone("08031234567")).toEqual({ phone: "2348031234567" });
  expect(checkPhone("+44 7700 900123")).toEqual({ phone: "447700900123" });
  expect(checkPhone("")).toEqual({ reason: "no_phone" });
  for (const bad of ["0123", "08221234567", "abc", "+234 803 123"]) expect(checkPhone(bad)).toEqual({ reason: "invalid_phone" });
});

describe("local live test", () => {
  const on = { NODE_ENV: "development", WHATSAPP_LIVE_TEST: "true", WHATSAPP_LIVE_TEST_NUMBERS: "0803 123 4567, +44 7700 900123" };
  test("needs the switch, at least one number and credentials", () => {
    Object.assign(process.env, live, on, { WHATSAPP_LIVE_TEST_NUMBERS: "" });
    expect(load().transportMode()).toBe("simulated");
    jest.resetModules(); Object.assign(process.env, on); delete process.env.WHATSAPP_ACCESS_TOKEN;
    expect(load().transportMode()).toBe("simulated");
    jest.resetModules(); Object.assign(process.env, live, on, { WHATSAPP_LIVE_TEST: "false" });
    expect(load().transportMode()).toBe("simulated");
  });
  test("sends only to the listed numbers", async () => {
    Object.assign(process.env, live, on);
    const cloud = require("../utils/whatsappCloud");
    const post = jest.spyOn(cloud, "postCloudMessage").mockResolvedValue({ messageId: "wamid.x" });
    const { transportMode, eventTransport, liveTestNumbers } = load();
    expect(transportMode()).toBe("live_test");
    expect(liveTestNumbers()).toEqual(["2348031234567", "447700900123"]);
    await expect(eventTransport().send({ to: "2348039999999" }, [])).rejects.toMatchObject({ providerRejected: true });
    expect(post).not.toHaveBeenCalled();
    await expect(eventTransport().send({ to: "2348031234567" }, [])).resolves.toMatchObject({ messageId: "wamid.x" });
    expect(post).toHaveBeenCalledTimes(1);
  });
  test("production ignores the live test switch", () => {
    Object.assign(process.env, live, on, { NODE_ENV: "production" });
    delete process.env.WHATSAPP_EVENT_TEMPLATE_APPROVED;
    expect(load().transportMode()).toBe("unavailable");
  });
});
