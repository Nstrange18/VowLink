const http = require("node:http");
const express = require("express");
const request = require("supertest");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { allowTestServer } = require("./setup.cjs");
jest.mock("../utils/email", () => ({}));
jest.mock("cloudinary", () => ({ v2: { config: jest.fn() } }));
const User = require("../models/User");
const Workspace = require("../models/EventWorkspace");
const { provisionWeddingAccount } = require("../services/eventWorkspaces");
const input = { partner1Name: "Local", partner2Name: "Test", email: "new-workspace@example.test", password: "synthetic-password" };
let server, writes, committed, session;
beforeAll(async () => {
  process.env.JWT_REFRESH_SECRET = "workspace-test-only-refresh-secret";
  const app = express(); app.use(express.json()); app.use("/auth", require("../routes/authRoutes"));
  server = http.createServer(app); allowTestServer(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
});
afterAll(async () => { await new Promise((resolve) => server.close(resolve)); });
beforeEach(() => {
  writes = []; committed = []; session = { syntheticSession: true };
  jest.spyOn(User, "init").mockResolvedValue(User);
  jest.spyOn(Workspace, "init").mockResolvedValue(Workspace);
  jest.spyOn(User, "findOne").mockResolvedValue(null);
  jest.spyOn(bcrypt, "hash").mockResolvedValue("synthetic-password-hash");
  jest.spyOn(User.prototype, "save").mockImplementation(async function (options) {
    await this.validate(); writes.push({ model: "User", document: this, options }); return this;
  });
  jest.spyOn(Workspace.prototype, "save").mockImplementation(async function (options) {
    await this.validate(); writes.push({ model: "EventWorkspace", document: this, options }); return this;
  });
  // Transaction contract test double; real replica-set rollback needs a separate integration environment.
  jest.spyOn(mongoose.connection, "transaction").mockImplementation(async (work) => {
    const result = await work(session); committed = [...writes]; return result;
  });
});
afterEach(() => {
  for (const mock of [User.init, Workspace.init, User.findOne, bcrypt.hash,
    User.prototype.save, Workspace.prototype.save, mongoose.connection.transaction]) mock.mockRestore();
});

test("provisions exactly one linked default wedding in a single transaction, in legacy authority", async () => {
  const user = await provisionWeddingAccount(input);
  expect(committed.map((w) => w.model)).toEqual(["User", "EventWorkspace"]);
  const workspace = committed[1].document;
  expect(workspace.ownerUserId.equals(user._id)).toBe(true);
  expect(user.defaultWorkspaceId.equals(workspace._id)).toBe(true);
  expect(workspace.isDefault).toBe(true);
  expect(user.workspaceMigration.toObject()).toEqual({ version: 1, state: "legacy", revision: 0 });
  expect(user.tier).toBe("unpaid");
  expect(user.whatsappCloudSendsUsed).toBe(0);
  expect(workspace.content.partner1Name).toBe(user.partner1Name);
  expect(workspace.content.toObject()).not.toHaveProperty("password");
  expect(writes.every((w) => w.options.session === session)).toBe(true);
  expect(mongoose.connection.transaction).toHaveBeenCalledWith(expect.any(Function), {
    readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, readPreference: "primary",
  });
});
test.each(["admin", "owner", null, ""])("does not provision platform/ambiguous role %s", async (role) => {
  await expect(provisionWeddingAccount({ ...input, role })).rejects.toMatchObject({ code: role === "admin" ? "PLATFORM_ACCOUNT" : "AMBIGUOUS_ACCOUNT_ROLE" });
  expect(mongoose.connection.transaction).not.toHaveBeenCalled();
});
test.each(["_id", "defaultWorkspaceId", "workspaceMigration", "tier", "whatsappCloudExtraSends"])("reserved field %s cannot turn provisioning into another-workspace/billing operation", async (field) => {
  await expect(provisionWeddingAccount({ ...input, [field]: "injected" })).rejects.toMatchObject({ code: "SIGNUP_FIELDS_RESERVED" });
  expect(mongoose.connection.transaction).not.toHaveBeenCalled();
});
test("user save failure prevents the workspace write and propagates transaction failure", async () => {
  User.prototype.save.mockRejectedValueOnce(new Error("synthetic user write failure"));
  await expect(provisionWeddingAccount(input)).rejects.toThrow("synthetic user write failure");
  expect(Workspace.prototype.save).not.toHaveBeenCalled();
  expect(committed).toEqual([]);
});
test("workspace save failure aborts provisioning; no nontransactional cleanup or fallback", async () => {
  Workspace.prototype.save.mockRejectedValueOnce(new Error("synthetic workspace write failure"));
  await expect(provisionWeddingAccount(input)).rejects.toThrow("synthetic workspace write failure");
  expect(User.prototype.save).toHaveBeenCalledWith({ session });
  expect(Workspace.prototype.save).toHaveBeenCalledWith({ session });
  expect(committed).toEqual([]);
});
test("unsupported transactions fail closed before any account writes", async () => {
  mongoose.connection.transaction.mockRejectedValueOnce(new Error("Transactions unavailable"));
  await expect(provisionWeddingAccount(input)).rejects.toThrow("Transactions unavailable");
  expect(User.prototype.save).not.toHaveBeenCalled();
  expect(Workspace.prototype.save).not.toHaveBeenCalled();
});
test("commit failure does not return a provisioned account", async () => {
  mongoose.connection.transaction.mockImplementationOnce(async (work) => { await work(session); throw new Error("Commit failed"); });
  await expect(provisionWeddingAccount(input)).rejects.toThrow("Commit failed");
  expect(committed).toEqual([]);
});
test("index initialization failure prevents signup writes", async () => {
  Workspace.init.mockRejectedValueOnce(new Error("Index unavailable"));
  await expect(provisionWeddingAccount(input)).rejects.toThrow("Index unavailable");
  expect(mongoose.connection.transaction).not.toHaveBeenCalled();
});
test("signup preserves its response and ignores caller ownership, role and billing claims", async () => {
  const response = await request(server).post("/auth/signup").send({ ...input, role: "admin", tier: "pro", defaultWorkspaceId: new mongoose.Types.ObjectId() });
  expect(response.status).toBe(201);
  expect(response.body).toMatchObject({ message: "Account created successfully", user: { tier: "unpaid", role: "user", email: input.email } });
  expect(typeof response.body.accessToken).toBe("string");
  expect(typeof response.body.refreshToken).toBe("string");
  expect(response.body.user).not.toHaveProperty("defaultWorkspaceId");
  expect(committed).toHaveLength(2);
});
test("failed signup returns no tokens or partially provisioned success", async () => {
  Workspace.prototype.save.mockRejectedValueOnce(new Error("Synthetic workspace failure"));
  const response = await request(server).post("/auth/signup").send(input);
  expect(response.status).toBe(500);
  expect(response.body).not.toHaveProperty("accessToken");
  expect(response.body).not.toHaveProperty("refreshToken");
  expect(committed).toEqual([]);
});
test("existing email rejection does not provision another workspace", async () => {
  User.findOne.mockResolvedValueOnce(new User(input));
  const response = await request(server).post("/auth/signup").send(input);
  expect(response.status).toBe(400);
  expect(mongoose.connection.transaction).not.toHaveBeenCalled();
});

test("Phase 1 public signup remains wedding compatibility and still requires partner names", async () => {
  const response = await request(server).post("/auth/signup").send({ email: input.email, password: input.password, type: "birthday" });
  expect(response.status).toBe(400);
  expect(response.body.message).toBe("All fields are required.");
  expect(mongoose.connection.transaction).not.toHaveBeenCalled();
});
