const { draftLimit, createEventDraft } = require("../services/eventSetup");
const { validateIdentityRegistration, validateEventCreation } = require("../utils/eventContracts");
const Workspace = require("../models/EventWorkspace");
const mongoose = require("mongoose");
const { legacyEventBoundary } = require("../middleware/legacyEventBoundary");
const identity = { displayName: "Organizer", email: "organizer@example.test", password: "Synthetic123!" };
afterEach(() => delete process.env.MAX_UNFINISHED_EVENT_DRAFTS);
test("draft cap defaults to five and rejects invalid deployment configuration", () => {
  expect(draftLimit()).toBe(5); process.env.MAX_UNFINISHED_EVENT_DRAFTS = "3"; expect(draftLimit()).toBe(3);
  for (const value of ["0", "-1", "NaN", "2.5", "101"]) {
    process.env.MAX_UNFINISHED_EVENT_DRAFTS = value; expect(() => draftLimit()).toThrow();
  }
});
test.each([undefined, "", "bad", "00000000-0000-0000-0000-000000000000", { injected: true }])("retry key %j fails before any database access", async (retryKey) => {
  await expect(createEventDraft({ accountId: "unused", retryKey, input: {} })).rejects.toMatchObject({ status: 400, code: "INVALID_RETRY_KEY" });
});
test("registration requires display name and accepts an optional phone", async () => {
  await expect(validateIdentityRegistration(identity)).resolves.toMatchObject({ displayName: "Organizer" });
  await expect(validateIdentityRegistration({ ...identity, phone: "+234 800 123 4567" })).resolves.toBeDefined();
  for (const extra of [{ displayName: " " }, { phone: "bad" }, { displayName: undefined }, { eventWriteRevision: 5 }]) {
    await expect(validateIdentityRegistration({ ...identity, ...extra })).rejects.toThrow();
  }
});
test("creation requires type and a nonblank title while permitting unfinished details", async () => {
  for (const shared of [undefined, {}, { title: " " }]) await expect(validateEventCreation({ type: "birthday", shared })).rejects.toThrow();
  await expect(validateEventCreation({ type: "birthday", shared: { title: "A party" } })).resolves.toBeDefined();
  await expect(new Workspace({ ownerUserId: new mongoose.Types.ObjectId(), type: "birthday" }).validate()).rejects.toThrow("title");
});
test.each(["wedding", "birthday"])("%s completion validates date/timezone/location without changing billing", async (type) => {
  const base = { ownerUserId: new mongoose.Types.ObjectId(), type, setupState: "ready", shared: { title: "Event", eventDate: "2030-01-01", timezone: "Africa/Lagos", locationState: "to_be_announced" },
    [type]: type === "wedding" ? { partner1Name: "A", partner2Name: "B" } : { honoreeName: "B", organizerName: "A" } };
  await expect(new Workspace(base).validate()).resolves.toBeUndefined();
  for (const change of [{ eventDate: undefined }, { eventDate: "2030-02-30" }, { timezone: "not/a-zone" }, { locationState: undefined }, { locationState: "specified", locationName: " " }]) {
    await expect(new Workspace({ ...base, shared: { ...base.shared, ...change } }).validate()).rejects.toThrow();
  }
  await expect(new Workspace({ ...base, shared: { ...base.shared, locationState: "specified", locationName: "Event hall" } }).validate()).resolves.toBeUndefined();
});
test("persisted workspace hydrates and validates without reassigning immutable defaults", async () => {
  const workspace = Workspace.hydrate({ _id: new mongoose.Types.ObjectId(), ownerUserId: new mongoose.Types.ObjectId(), type: "birthday",
    isDefault: false, dataSource: "workspace", entitlementPolicy: "none", setupState: "draft", shared: { title: "Reloaded" }, __v: 0 });
  workspace.birthday = { honoreeName: "Robin" };
  await expect(workspace.validate()).resolves.toBeUndefined();
  workspace.ownerUserId = new mongoose.Types.ObjectId();
  await expect(workspace.validate()).rejects.toThrow("immutable");
});
test.each([["GET", "/invitations/slug/example"], ["GET", "/invitations/slug/example/wishes"],
  ["POST", "/rsvps"], ["POST", "/invitations/check-in/staff/search"], ["POST", "/invitations/check-in/token/access"],
  ["PATCH", "/invitations/check-in/staff/guest-id/undo"], ["POST", "/auth/registry/verify"], ["POST", "/analytics/visit"]])("public guest action %s %s retains its own authorization", async (method, path) => {
  const next = jest.fn();
  await legacyEventBoundary({ method, path, headers: { authorization: "Bearer synthetic-not-a-real-token" } }, {}, next);
  expect(next).toHaveBeenCalledTimes(1);
});
