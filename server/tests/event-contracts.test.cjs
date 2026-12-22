const mongoose = require("mongoose");
const User = require("../models/User");
const Workspace = require("../models/EventWorkspace");
const { EVENT_TYPES, validateIdentityRegistration, validateEventCreation } = require("../utils/eventContracts");
const ownerUserId = new mongoose.Types.ObjectId();
const ready = (type, details) => new Workspace({ ownerUserId, type, setupState: "ready", shared: {
  title: "Synthetic event", eventDate: "2027-05-01", timezone: "Africa/Lagos", locationState: "to_be_announced" }, [type]: details });

test("identity registration is independent of wedding details and does not provision anything", async () => {
  const identity = await validateIdentityRegistration({ displayName: "Organizer", email: " ACCOUNT@example.test ", password: "local-only-password" });
  expect(identity).toEqual({ displayName: "Organizer", email: "account@example.test", password: "local-only-password" });
  const user = new User(identity);
  await expect(user.validate()).resolves.toBeUndefined();
  expect(user.partner1Name).toBeUndefined(); expect(user.partner2Name).toBeUndefined();
  expect(user.defaultWorkspaceId).toBeUndefined(); expect(user.workspaceMigration).toBeUndefined();
});
test.each(["partner1Name", "weddingDate", "role", "tier", "defaultWorkspaceId", "workspaceMigration"])("identity contract rejects reserved or event field %s", async (field) => {
  await expect(validateIdentityRegistration({ displayName: "Organizer", email: "account@example.test", password: "local-only-password", [field]: "injected" })).rejects.toThrow();
});
test("legacy wedding account saves still reject blank/missing partner names", async () => {
  for (const names of [{ partner1Name: "A" }, { partner1Name: " ", partner2Name: "B" }, { partner1Name: "", partner2Name: "" }]) {
    await expect(new User({ email: "legacy@example.test", password: "synthetic-only", ...names }).validate()).rejects.toThrow();
  }
});
test.each([{ email: "bad", password: "local-only-password" }, { email: "a@example.test", password: "short" }])("identity contract validates credentials %j", async (input) => {
  await expect(validateIdentityRegistration({ displayName: "Organizer", ...input })).rejects.toThrow();
});
test("server catalog is the approved universal list, never activities or arbitrary types", async () => {
  expect(Object.isFrozen(EVENT_TYPES)).toBe(true);
  expect(EVENT_TYPES).toEqual(["wedding", "birthday", "anniversary", "graduation", "corporate", "conference", "seminar",
    "party", "religious", "community", "dinner", "social", "custom"]);
  for (const type of ["ceremony", "reception", "other", "Wedding", "ticketed"]) {
    await expect(validateEventCreation({ type, shared: { title: "Event" } })).rejects.toThrow();
  }
  await expect(validateEventCreation({})).rejects.toThrow();
});
test.each(["wedding", "birthday"])("%s can be an incomplete draft without fake names", async (type) => {
  const input = await validateEventCreation({ type, shared: { title: "Draft event" } });
  const workspace = new Workspace({ ownerUserId, ...input });
  await expect(workspace.validate()).resolves.toBeUndefined();
  expect(workspace.setupState).toBe("draft"); expect(workspace.isDefault).toBe(false);
  expect(workspace.dataSource).toBe("workspace"); expect(workspace.entitlementPolicy).toBe("none");
  expect(workspace.content).toBeUndefined();
});
test("valid event data without an explicit owner cannot validate", async () => {
  await expect(new Workspace({ type: "birthday", birthday: { organizerName: "A", honoreeName: "B" } }).validate()).rejects.toThrow("ownerUserId");
});
test("wedding completion requires its two partner names; it does not require birthday fields", async () => {
  await expect(ready("wedding", { partner1Name: "Alex" }).validate()).rejects.toThrow("partner2Name");
  await expect(ready("wedding", { partner1Name: "Alex", partner2Name: "Sam" }).validate()).resolves.toBeUndefined();
});
test("birthday organizer can create an event for a different honoree without partner names or a birth date", async () => {
  const workspace = ready("birthday", { organizerName: "Pat (parent)", honoreeName: "Robin" });
  await expect(workspace.validate()).resolves.toBeUndefined();
  expect(workspace.birthday.organizerName).not.toBe(workspace.birthday.honoreeName);
  expect(workspace.wedding).toBeUndefined(); expect(workspace.toObject()).not.toHaveProperty("partner1Name");
  await expect(ready("birthday", { organizerName: "Pat" }).validate()).rejects.toThrow("honoreeName");
  await expect(ready("birthday", { honoreeName: "Robin" }).validate()).rejects.toThrow("organizerName");
});
test.each(["wedding", "birthday"])("%s completion requires a shared title", async (type) => {
  const workspace = ready(type, type === "wedding" ? { partner1Name: "A", partner2Name: "B" } : { organizerName: "A", honoreeName: "B" });
  workspace.shared.title = " ";
  await expect(workspace.validate()).rejects.toThrow("title");
});
test("type-specific details cannot cross types, including in incomplete drafts", async () => {
  await expect(validateEventCreation({ type: "birthday", shared: { title: "Party" }, wedding: { partner1Name: "Wrong" } })).rejects.toThrow();
  await expect(validateEventCreation({ type: "wedding", shared: { title: "Party" }, birthday: { honoreeName: "Wrong" } })).rejects.toThrow();
  await expect(validateEventCreation({ type: "birthday", shared: { title: "Party" }, birthday: { partner1Name: "Wrong" } })).rejects.toThrow();
});
test.each(["ownerUserId", "_id", "setupState", "isDefault", "dataSource", "entitlementPolicy", "content", "tier", "whatsappCloudExtraSends"])("event creation rejects server-owned field %s", async (field) => {
  await expect(validateEventCreation({ type: "birthday", shared: { title: "Party" }, [field]: "injected" })).rejects.toThrow();
});
test("shared event fields validate dates/timezones without wedding-specific requirements", async () => {
  await expect(validateEventCreation({ type: "birthday", shared: { title: "Party", timezone: "Africa/Lagos", startsAt: "2027-05-01", endsAt: "2027-05-02" } })).resolves.toBeDefined();
  for (const shared of [{ timezone: "not/a-zone" }, { startsAt: "bad" },
    { startsAt: "2027-05-02", endsAt: "2027-05-01" }, { startsAt: "2027-05-01", rsvpDeadline: "2027-05-02" }, { partner1Name: "Wrong" }]) {
    await expect(validateEventCreation({ type: "wedding", shared: { title: "Wedding", ...shared } })).rejects.toThrow();
  }
});
test("new events cannot inherit an existing wedding's entitlement policy or compatibility snapshot", async () => {
  for (const injected of [{ entitlementPolicy: "legacy_account" }, { isDefault: true }, { content: { partner1Name: "A", partner2Name: "B" } }]) {
    await expect(new Workspace({ ownerUserId, type: "birthday", ...injected }).validate()).rejects.toThrow();
  }
  await expect(new Workspace({ ownerUserId, type: "birthday", dataSource: "legacy_user", isDefault: true,
    entitlementPolicy: "legacy_account", content: { partner1Name: "A", partner2Name: "B" } }).validate()).rejects.toThrow();
});

describe("universal event categories", () => {
  const ready = (input) => { const w = new Workspace({ ownerUserId, setupState: "ready", ...input }); return w.validate(); };
  const shared = { title: "Launch night", eventDate: "2031-05-01", timezone: "Africa/Lagos", locationState: "specified", locationName: "Hall A" };
  test("generic categories use host details and never wedding or birthday fields", async () => {
    await expect(ready({ type: "corporate", shared, host: { hostName: "Acme Ltd" } })).resolves.toBeUndefined();
    await expect(ready({ type: "corporate", shared, wedding: { partner1Name: "A", partner2Name: "B" } })).rejects.toThrow(/do not belong/);
    await expect(ready({ type: "wedding", shared, host: { hostName: "x" } })).rejects.toThrow(/do not belong/);
    await expect(ready({ type: "seminar", shared })).rejects.toThrow(/hostName/);
    await expect(ready({ type: "seminar", shared })).rejects.toThrow(/Add the host's name\./);
    await expect(ready({ type: "custom", shared, host: { hostName: "Bisi" } })).rejects.toThrow(/Say what kind of event this is\./);
  });
  test("custom events must name their category; others may not", async () => {
    await expect(ready({ type: "custom", shared, host: { hostName: "Bisi" } })).rejects.toThrow(/customCategory/);
    await expect(ready({ type: "custom", shared, host: { hostName: "Bisi", customCategory: "Book launch" } })).resolves.toBeUndefined();
    await expect(ready({ type: "party", shared, host: { hostName: "Bisi", customCategory: "Rave" } })).rejects.toThrow(/custom events/);
  });
  test("virtual events need a secure link and no venue; hybrid needs both", async () => {
    const online = { title: "Webinar", eventDate: "2031-05-01", timezone: "Africa/Lagos", format: "virtual" };
    await expect(ready({ type: "seminar", shared: online, host: { hostName: "Acme" } })).rejects.toThrow(/onlineUrl/);
    await expect(ready({ type: "seminar", shared: { ...online, onlineUrl: "https://meet.example.com/abc" }, host: { hostName: "Acme" } })).resolves.toBeUndefined();
    await expect(ready({ type: "seminar", shared: { ...online, onlineUrl: "http://insecure.example.com" }, host: { hostName: "Acme" } })).rejects.toThrow(/https/);
    await expect(ready({ type: "conference", shared: { ...online, format: "hybrid", onlineUrl: "https://x.example.com" }, host: { hostName: "Acme" } })).rejects.toThrow(/locationState/);
    await expect(ready({ type: "conference", shared: { ...shared, format: "hybrid", onlineUrl: "https://x.example.com" }, host: { hostName: "Acme" } })).resolves.toBeUndefined();
  });
  test("existing weddings and birthdays without a format stay valid as in-person events", async () => {
    await expect(ready({ type: "wedding", shared, wedding: { partner1Name: "Ada", partner2Name: "Tobi" } })).resolves.toBeUndefined();
    await expect(ready({ type: "birthday", shared, birthday: { honoreeName: "Robin", organizerName: "Pat" } })).resolves.toBeUndefined();
  });
});
