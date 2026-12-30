const mongoose = require("mongoose");
const User = require("../models/User");
const Workspace = require("../models/EventWorkspace");
const { WEDDING_FIELDS, ACCOUNT_IDENTITY_FIELDS, ACCOUNT_BILLING_FIELDS, ACCOUNT_INTERNAL_FIELDS,
  weddingContentFromAccount } = require("../utils/workspaceFields");
const values = { partner1Name: "Test", partner2Name: "Couple", email: "workspace@example.test", password: "synthetic-only" };

test("every User field has exactly one explicit ownership classification", () => {
  const classified = [...WEDDING_FIELDS, ...ACCOUNT_IDENTITY_FIELDS, ...ACCOUNT_BILLING_FIELDS, ...ACCOUNT_INTERNAL_FIELDS];
  expect(new Set(classified).size).toBe(classified.length);
  expect([...classified].sort()).toEqual(Object.keys(User.schema.obj).sort());
  expect(Object.isFrozen(WEDDING_FIELDS)).toBe(true);
});
test("legacy accounts validate without provisioning or migration metadata", async () => {
  const user = new User(values);
  await expect(user.validate()).resolves.toBeUndefined();
  expect(user.defaultWorkspaceId).toBeUndefined();
  expect(user.workspaceMigration).toBeUndefined();
});
test("content selector excludes credentials, monetary balances and unknown fields", () => {
  const user = new User({ ...values, tier: "pro", honeymoonFundCurrent: 450, whatsappCloudSendsUsed: 3,
    checkInPinHash: "synthetic-pin-hash", weddingSite: { faq: { enabled: true, items: [{ question: "Where?", answer: "Here." }] } } });
  const content = weddingContentFromAccount({ ...user.toObject(), unexpected: "private" });
  for (const key of [...ACCOUNT_IDENTITY_FIELDS, ...ACCOUNT_BILLING_FIELDS, ...ACCOUNT_INTERNAL_FIELDS, "unexpected"]) expect(content).not.toHaveProperty(key);
  expect(content.weddingSite.faq.items).toHaveLength(1);
  expect(content.checkInPinHash).toBe("synthetic-pin-hash"); // internal content; never a public DTO
});
test("workspace content preserves legacy values and embedded IDs without changing User schema", async () => {
  const user = new User({ ...values, timeline: [{ time: "12:00", title: "Ceremony" }],
    aiGeneratedImages: [{ imageUrl: "/synthetic.jpg", cloudinaryPublicId: "local-only" }] });
  const content = weddingContentFromAccount(user);
  const workspace = new Workspace({ ownerUserId: user._id, type: "wedding", isDefault: true,
    dataSource: "legacy_user", entitlementPolicy: "legacy_account", content });
  await expect(workspace.validate()).resolves.toBeUndefined();
  expect(workspace.content.toObject()).toEqual(content);
  expect(typeof User.schema.path("partner1Name").options.required).toBe("function");
  expect(User.schema.path("email")).toBeDefined();
});
test("workspace requires ownership and only supports launch types; schema retains unique compatibility mapping index", async () => {
  const workspace = new Workspace({ type: "conference" });
  await expect(workspace.validate()).rejects.toThrow();
  const [keys, options] = Workspace.schema.indexes().find(([, options]) => options.unique);
  expect(keys).toEqual({ ownerUserId: 1, isDefault: 1 });
  expect(options).toMatchObject({ unique: true, partialFilterExpression: { isDefault: true } });
  expect(Workspace.schema.path("ownerUserId").options.immutable).toBe(true);
});
test("workspace content refuses account/unknown fields and preserves FAQ limits", async () => {
  const forbidden = new Workspace({ ownerUserId: new mongoose.Types.ObjectId(), content: { ...values } });
  await expect(forbidden.validate()).rejects.toThrow();
  const workspace = new Workspace({ ownerUserId: new mongoose.Types.ObjectId(), type: "wedding", isDefault: true,
    dataSource: "legacy_user", entitlementPolicy: "legacy_account", content: { partner1Name: "A", partner2Name: "B",
    weddingSite: { faq: { items: Array(11).fill({ question: "Q", answer: "A" }) } } } });
  await expect(workspace.validate()).rejects.toThrow();
});
test("shadow and workspace authority cannot be enabled through migration metadata", async () => {
  const user = new User({ ...values, workspaceMigration: { version: 1, state: "shadow", revision: 0 } });
  await expect(user.validate()).rejects.toThrow();
});
test("internal mapping metadata is excluded from normal queries and embedded rollback has no version key", () => {
  expect(User.schema.path("defaultWorkspaceId").options.select).toBe(false);
  expect(User.schema.path("workspaceMigration").options.select).toBe(false);
  expect(User.schema.path("workspaceMigration").schema.options.versionKey).toBe(false);
  expect(Workspace.schema.path("content").schema.options.versionKey).toBe(false);
  expect(Workspace.schema.options.versionKey).toBe("__v");
});
