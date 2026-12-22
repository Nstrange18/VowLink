const mongoose = require("mongoose");
const User = require("../models/User");
const Workspace = require("../models/EventWorkspace");
const { resolveDefaultWorkspace, resolveOwnedWorkspace, assertDefaultWorkspaceMapping } = require("../services/eventWorkspaces");
const { resolveWorkspace } = require("../middleware/workspace");
const id = () => new mongoose.Types.ObjectId();
const A = id(), B = id(), A1 = id(), A2 = id(), B1 = id();
let account, records;
beforeEach(() => {
  account = { _id: A, role: "user", defaultWorkspaceId: A1, partner1Name: "Legacy A", partner2Name: "Legacy B" };
  records = [
    { _id: A1, ownerUserId: A, isDefault: true, type: "wedding", dataSource: "legacy_user", entitlementPolicy: "legacy_account" },
    { _id: A2, ownerUserId: A, isDefault: false, type: "birthday", dataSource: "workspace", entitlementPolicy: "none" },
    { _id: B1, ownerUserId: B, isDefault: true, type: "wedding", dataSource: "legacy_user", entitlementPolicy: "legacy_account" },
  ];
  jest.spyOn(User, "findById").mockImplementation(() => ({ select: () => ({ lean: async () => account }) }));
  jest.spyOn(Workspace, "findOne").mockImplementation((query) => ({ lean: async () => records.find((record) =>
    Object.entries(query).every(([key, value]) => String(record[key]) === String(value))) || null }));
});
afterEach(() => { User.findById.mockRestore(); Workspace.findOne.mockRestore(); });
test("A1 resolves implicitly and explicitly with User still authoritative", async () => {
  const result = await resolveDefaultWorkspace({ accountId: A });
  expect(String(result.workspaceId)).toBe(String(A1));
  expect(result.authority).toBe("user");
  expect((await resolveDefaultWorkspace({ accountId: A, workspaceId: A1 })).kind).toBe("mapped");
  expect(Workspace.findOne).toHaveBeenCalledWith({ _id: A1, ownerUserId: A, isDefault: true, type: "wedding" });
});
test.each([A2, B1, id(), "invalid", null])("explicit non-default/foreign/malformed workspace %s is inaccessible", async (workspaceId) => {
  await expect(resolveDefaultWorkspace({ accountId: A, workspaceId })).rejects.toMatchObject({ status: 404 });
  expect(Workspace.findOne).not.toHaveBeenCalled();
});
test("B can resolve B1 but cannot resolve A1", async () => {
  account = { _id: B, role: "user", defaultWorkspaceId: B1 };
  expect(String((await resolveDefaultWorkspace({ accountId: B })).workspaceId)).toBe(String(B1));
  await expect(resolveDefaultWorkspace({ accountId: B, workspaceId: A1 })).rejects.toMatchObject({ status: 404 });
});
test.each(["missing", "wrong-owner", "non-default"])("corrupt mapping %s fails closed instead of falling back", async (problem) => {
  if (problem === "missing") records = records.filter((r) => String(r._id) !== String(A1));
  if (problem === "wrong-owner") records[0].ownerUserId = B;
  if (problem === "non-default") records[0].isDefault = false;
  await expect(resolveDefaultWorkspace({ accountId: A })).rejects.toMatchObject({ code: "INVALID_WORKSPACE_MAPPING" });
});
test("existing users without mappings get legacy context, no creation or write", async () => {
  delete account.defaultWorkspaceId;
  expect(await resolveDefaultWorkspace({ accountId: A })).toMatchObject({ kind: "legacy", workspace: null, authority: "user" });
  await expect(resolveDefaultWorkspace({ accountId: A, workspaceId: A1 })).rejects.toMatchObject({ status: 404 });
  expect(Workspace.findOne).not.toHaveBeenCalled();
});
test.each([undefined, "owner", "", null])("ambiguous role %s is reported without guessing", async (role) => {
  account.role = role;
  await expect(resolveDefaultWorkspace({ accountId: A })).rejects.toMatchObject({ status: 409, code: "AMBIGUOUS_ACCOUNT_ROLE" });
});
test("platform admins receive no wedding context", async () => {
  account.role = "admin";
  await expect(resolveDefaultWorkspace({ accountId: A })).rejects.toMatchObject({ status: 403, code: "PLATFORM_ACCOUNT" });
});
test.each([undefined, "invalid"])("missing/malformed authenticated ID is rejected: %s", async (accountId) => {
  await expect(resolveDefaultWorkspace({ accountId })).rejects.toMatchObject({ status: 401 });
  expect(User.findById).not.toHaveBeenCalled();
});
test("deleted account cannot use a still-valid JWT identity", async () => {
  account = null;
  await expect(resolveDefaultWorkspace({ accountId: A })).rejects.toMatchObject({ status: 401 });
});
test("mapping validator checks both pointer and owner", () => {
  expect(() => assertDefaultWorkspaceMapping(account, records[1])).toThrow("mapping needs review");
  expect(() => assertDefaultWorkspaceMapping({ role: "user" }, { isDefault: true, type: "wedding" })).toThrow("mapping needs review");
});
test("malformed stored mapping does not trigger a cast error or legacy fallback", async () => {
  account.defaultWorkspaceId = "corrupt";
  await expect(resolveDefaultWorkspace({ accountId: A })).rejects.toMatchObject({ status: 409, code: "INVALID_WORKSPACE_MAPPING" });
  expect(Workspace.findOne).not.toHaveBeenCalled();
});
test("equivalent uppercase hexadecimal ID resolves the same default workspace", async () => {
  expect((await resolveDefaultWorkspace({ accountId: A, workspaceId: String(A1).toUpperCase() })).kind).toBe("mapped");
});
test("middleware trusts verified req.user.id, not body/query/JWT workspace claims", async () => {
  const req = { user: { id: String(A), defaultWorkspaceId: B1, role: "admin" }, params: {},
    body: { accountId: B, workspaceId: B1 }, query: { workspaceId: B1 } };
  const next = jest.fn();
  await resolveWorkspace(req, {}, next);
  expect(next).toHaveBeenCalledTimes(1);
  expect(String(req.workspaceContext.workspaceId)).toBe(String(A1));
});
test("middleware rejects explicit A2 before reaching a handler", async () => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() }, next = jest.fn();
  await resolveWorkspace({ user: { id: A }, params: { workspaceId: A2 } }, res, next);
  expect(res.status).toHaveBeenCalledWith(404);
  expect(next).not.toHaveBeenCalled();
});
test("database failures return generic middleware errors without diagnostics", async () => {
  User.findById.mockImplementation(() => { throw new Error("synthetic private database detail"); });
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await resolveWorkspace({ user: { id: A } }, res, jest.fn());
  expect(res.status).toHaveBeenCalledWith(500);
  expect(res.json).toHaveBeenCalledWith({ message: "Could not resolve wedding workspace." });
});

test("explicit ownership resolver authorizes wedding and birthday under one account without default fallback", async () => {
  expect((await resolveOwnedWorkspace({ accountId: A, workspaceId: A1 })).authority).toBe("user");
  const birthday = await resolveOwnedWorkspace({ accountId: A, workspaceId: A2 });
  expect(birthday).toMatchObject({ authority: "workspace", workspace: { type: "birthday", entitlementPolicy: "none" } });
  await expect(resolveOwnedWorkspace({ accountId: A, workspaceId: B1 })).rejects.toMatchObject({ status: 404 });
  await expect(resolveOwnedWorkspace({ accountId: A })).rejects.toMatchObject({ status: 404 });
});

test("owned resolver uses database role and ownership even when no default mapping exists", async () => {
  delete account.defaultWorkspaceId;
  expect((await resolveOwnedWorkspace({ accountId: A, workspaceId: A2 })).workspace.type).toBe("birthday");
  records[1].ownerUserId = B;
  await expect(resolveOwnedWorkspace({ accountId: A, workspaceId: A2 })).rejects.toMatchObject({ status: 404 });
  account.role = "admin";
  await expect(resolveOwnedWorkspace({ accountId: A, workspaceId: A1 })).rejects.toMatchObject({ code: "PLATFORM_ACCOUNT" });
});

test("identity-only accounts never get a guessed legacy wedding from a missing mapping", async () => {
  account = { _id: A, role: "user" };
  await expect(resolveDefaultWorkspace({ accountId: A })).rejects.toMatchObject({ code: "LEGACY_WEDDING_REQUIRED", status: 409 });
  expect((await resolveOwnedWorkspace({ accountId: A, workspaceId: A2 })).authority).toBe("workspace");
});
