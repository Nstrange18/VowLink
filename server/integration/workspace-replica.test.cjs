// Opt-in real MongoDB integration tests. Not included in Jest's mocked unit suite.
const { test, before, after, mock } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const net = require("node:net");
const http = require("node:http");

// Never inherit provider credentials or load dotenv/server.js.
for (const key of Object.keys(process.env)) {
  if (!/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|HOME|NODE_TEST_CONTEXT)$/i.test(key)) delete process.env[key];
}
Object.assign(process.env, { NODE_ENV: "test", JWT_SECRET: crypto.randomBytes(32).toString("hex"),
  JWT_REFRESH_SECRET: crypto.randomBytes(32).toString("hex"), PUBLIC_SITE_URL: "http://localhost:5173" });
let externalAttempts = 0;
const originalConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof options === "object" ? options.host : args[1];
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) { externalAttempts++; throw new Error("Integration tests block external TCP."); }
  return originalConnect.apply(this, args);
};
const originalFetch = globalThis.fetch;
globalThis.fetch = () => { externalAttempts++; throw new Error("Integration tests block provider fetch."); };

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const express = require("express");
const request = require("supertest");
const { startLocalReplica } = require("../scripts/local-replica.cjs");
let replica, server, User, Workspace, Invitation, provisionWeddingAccount, resolveDefaultWorkspace, resolveOwnedWorkspace, signedUp;
const password = "SyntheticLocalOnly123!";
const values = (email) => ({ partner1Name: "Synthetic", partner2Name: "Wedding", email, password });
const signup = (body) => request(server).post("/auth/signup").send(body);
const auth = (req, token) => req.set("Authorization", `Bearer ${token}`);
function noInternalFields(value) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    assert.ok(!["defaultWorkspaceId", "workspaceMigration", "workspaceId", "sourceRevision", "ownerUserId", "schemaVersion", "dataSource", "entitlementPolicy", "setupState", "eventWriteRevision", "creationKey", "creationFingerprint"].includes(key), `Internal field leaked: ${key}`);
    noInternalFields(child);
  }
}

before(async () => {
  replica = await startLocalReplica({ database: "vowlink_workspace_integration" });
  await mongoose.connect(replica.uri, { serverSelectionTimeoutMS: 10000 });
  assert.equal((await mongoose.connection.db.admin().command({ hello: 1 })).setName, `vowlink-local-${replica.port}`);
  User = require("../models/User"); Workspace = require("../models/EventWorkspace"); Invitation = require("../models/Invitation");
  ({ provisionWeddingAccount, resolveDefaultWorkspace, resolveOwnedWorkspace } = require("../services/eventWorkspaces"));
  await Promise.all([User.init(), Workspace.init(), Invitation.init()]);
  // Isolate email side effects while retaining real RSVP handlers and persistence.
  const email = require("../utils/email");
  for (const name of ["sendRsvpCoupleAlert", "sendRsvpGuestConfirmation", "sendRsvpLimitReachedAlert"]) mock.method(email, name, async () => {});
  const app = express(); app.use(express.json());
  app.use("/accounts", require("../routes/accountRoutes"));
  app.use("/events", require("../routes/eventRoutes"));
  app.use(require("../middleware/legacyEventBoundary").legacyEventBoundary);
  app.use("/auth", require("../routes/authRoutes"));
  app.use("/invitations", require("../routes/invitationRoutes"));
  app.use("/rsvps", require("../routes/rsvpRoutes"));
  server = http.createServer(app);
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
}, { timeout: 60000 });
after(async () => {
  try {
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    mock.restoreAll(); await mongoose.disconnect(); await replica?.stop();
    assert.equal(externalAttempts, 0, "No external service calls are permitted.");
  } finally { net.Socket.prototype.connect = originalConnect; globalThis.fetch = originalFetch; }
});

test("actual unique email/default-workspace indexes exist", async () => {
  const index = (await Workspace.collection.indexes()).find((i) => i.key.ownerUserId && i.unique);
  assert.equal(index.unique, true); assert.deepEqual(index.partialFilterExpression, { isDefault: true });
  assert.equal((await User.collection.indexes()).find((i) => i.key.email).unique, true);
});
test("public signup creates one correctly mapped workspace and ignores injected workspace/billing claims", async () => {
  const fake = new mongoose.Types.ObjectId();
  const response = await signup({ ...values("signup@example.test"), role: "admin", tier: "pro", ownerUserId: fake,
    defaultWorkspaceId: fake, workspaceMigration: { state: "workspace", revision: 99 },
    workspaceId: fake, _id: fake, type: "birthday", isDefault: false, schemaVersion: 99, sourceRevision: 99,
    content: { partner1Name: "Injected" }, whatsappCloudExtraSends: 900 });
  assert.equal(response.status, 201); signedUp = response.body;
  const user = await User.findOne({ email: "signup@example.test" }).select("+defaultWorkspaceId +workspaceMigration");
  const spaces = await Workspace.find({ ownerUserId: user._id });
  assert.equal(await User.countDocuments({ email: user.email }), 1); assert.equal(spaces.length, 1);
  assert.ok(user.defaultWorkspaceId.equals(spaces[0]._id)); assert.equal(spaces[0].isDefault, true);
  assert.equal(spaces[0].content.partner1Name, "Synthetic"); assert.equal(user.tier, "unpaid");
  assert.ok(!user._id.equals(fake)); assert.equal(spaces[0].type, "wedding"); assert.equal(spaces[0].sourceRevision, 0);
  assert.equal(user.whatsappCloudExtraSends, 0); assert.equal(user.workspaceMigration.state, "legacy");
  noInternalFields(response.body); noInternalFields(jwt.decode(response.body.accessToken)); noInternalFields(jwt.decode(response.body.refreshToken));
  const me = await auth(request(server).get("/auth/me"), response.body.accessToken);
  assert.equal(me.status, 200); noInternalFields(me.body);
  const login = await request(server).post("/auth/login").send({ email: user.email, password });
  assert.equal(login.status, 200); noInternalFields(login.body); noInternalFields(jwt.decode(login.body.accessToken));
  const refreshed = await request(server).post("/auth/refresh").send({ refreshToken: response.body.refreshToken });
  assert.equal(refreshed.status, 200); noInternalFields(jwt.decode(refreshed.body.accessToken));
});
test("real transaction rolls back User when workspace save fails; no tokens or orphan records", async (t) => {
  const beforeUsers = await User.countDocuments(), beforeSpaces = await Workspace.countDocuments();
  let observedUncommittedUser = false;
  t.mock.method(Workspace.prototype, "save", async function (options) {
    observedUncommittedUser = !!await User.findById(this.ownerUserId).session(options.session);
    throw new Error("Synthetic workspace failure: private diagnostics must not reach client");
  });
  const response = await signup(values("rollback@example.test"));
  assert.equal(response.status, 500); assert.equal(observedUncommittedUser, true);
  assert.equal(response.body.accessToken, undefined); assert.ok(!JSON.stringify(response.body).includes("private diagnostics"));
  assert.equal(await User.countDocuments(), beforeUsers); assert.equal(await Workspace.countDocuments(), beforeSpaces);
});
test("six concurrent internal provisioning attempts for one email commit one account/default only", async () => {
  const results = await Promise.allSettled(Array.from({ length: 6 }, () => provisionWeddingAccount(values("provision-race@example.test"))));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  for (const result of results.filter((r) => r.status === "rejected")) assert.equal(result.reason.code, 11000, `${result.reason.name}: ${result.reason.message}`);
  const user = await User.findOne({ email: "provision-race@example.test" }).select("+defaultWorkspaceId");
  assert.equal(await User.countDocuments({ email: user.email }), 1);
  assert.equal(await Workspace.countDocuments({ ownerUserId: user._id }), 1);
});
test("concurrent public signup preserves duplicate-email response and leaves no workspace orphan", async () => {
  const responses = await Promise.all([signup(values("public-race@example.test")), signup(values("public-race@example.test"))]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [201, 400]);
  assert.equal(responses.find((r) => r.status === 400).body.message, "An account with this email already exists.");
  const user = await User.findOne({ email: "public-race@example.test" });
  assert.equal(await Workspace.countDocuments({ ownerUserId: user._id }), 1);
  assert.equal((await Workspace.aggregate([{ $lookup: { from: "users", localField: "ownerUserId", foreignField: "_id", as: "owner" } }, { $match: { owner: { $size: 0 } } }])).length, 0);
});
test("an actual MongoDB workspace insert failure rolls the account back", async (t) => {
  const collision = await Workspace.findOne();
  const beforeUsers = await User.countDocuments(), beforeSpaces = await Workspace.countDocuments();
  const originalSave = Workspace.prototype.save;
  t.mock.method(Workspace.prototype, "save", function (options) {
    this._id = collision._id; // Force an actual MongoDB duplicate _id insert failure.
    return originalSave.call(this, options);
  });
  const response = await signup(values("database-rollback@example.test"));
  assert.equal(response.status, 500); assert.equal(response.body.accessToken, undefined);
  assert.equal(await User.countDocuments(), beforeUsers); assert.equal(await Workspace.countDocuments(), beforeSpaces);
  assert.equal(await User.countDocuments({ email: "database-rollback@example.test" }), 0);
});
test("MongoDB itself rejects concurrent duplicate default workspaces for the same owner", async () => {
  const owner = await User.create(values("index-owner@example.test"));
  const results = await Promise.allSettled(Array.from({ length: 2 }, () => Workspace.create({ ownerUserId: owner._id,
    type: "wedding", isDefault: true, dataSource: "legacy_user", entitlementPolicy: "legacy_account",
    content: { partner1Name: "A", partner2Name: "B" } })));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.code, 11000);
  assert.equal(await Workspace.countDocuments({ ownerUserId: owner._id, isDefault: true }), 1);
});
test("distinct concurrent accounts each receive exactly one mapped default", async () => {
  const users = await Promise.all(Array.from({ length: 4 }, (_, i) => provisionWeddingAccount(values(`parallel-${i}@example.test`))));
  for (const user of users) {
    assert.equal(await Workspace.countDocuments({ ownerUserId: user._id }), 1);
    assert.ok((await Workspace.findById(user.defaultWorkspaceId)).ownerUserId.equals(user._id));
  }
});
test("real resolver allows A1 and denies A2 under the same account and B1 under another", async () => {
  const account = await User.findOne({ email: "signup@example.test" }).select("+defaultWorkspaceId");
  const other = await User.findOne({ email: "parallel-0@example.test" }).select("+defaultWorkspaceId");
  // Synthetic fixture only: there is no additional-workspace creation API.
  const second = await Workspace.create({ ownerUserId: account._id, type: "birthday", shared: { title: "Synthetic birthday" }, birthday: { honoreeName: "Synthetic honoree", organizerName: "Synthetic organizer" } });
  const resolved = await resolveDefaultWorkspace({ accountId: account._id, workspaceId: account.defaultWorkspaceId });
  assert.equal(resolved.kind, "mapped"); assert.equal(resolved.authority, "user");
  assert.ok(resolved.workspaceId.equals(account.defaultWorkspaceId));
  for (const workspaceId of [second._id, other.defaultWorkspaceId]) {
    await assert.rejects(resolveDefaultWorkspace({ accountId: account._id, workspaceId }), { status: 404, code: "WORKSPACE_UNAVAILABLE" });
  }
  await assert.rejects(resolveDefaultWorkspace({ accountId: other._id, workspaceId: account.defaultWorkspaceId }), { status: 404, code: "WORKSPACE_UNAVAILABLE" });
});
test("legacy account authenticates, edits settings, creates/opens unchanged invitation URL and edits RSVP", async () => {
  const user = await User.create({ ...values("legacy@example.test"), password: await bcrypt.hash(password, 10), tier: "pro", venue: "Original venue" });
  assert.equal(user.defaultWorkspaceId, undefined);
  const login = await request(server).post("/auth/login").send({ email: user.email, password });
  assert.equal(login.status, 200); const token = login.body.accessToken;
  assert.equal((await resolveDefaultWorkspace({ accountId: user._id })).kind, "legacy");
  const update = await auth(request(server).put("/auth/me"), token).send({ venue: "Updated legacy venue",
    weddingSite: { faq: { enabled: true, items: [{ question: "Legacy FAQ?", answer: "Still on User." }] } },
    defaultWorkspaceId: new mongoose.Types.ObjectId(), workspaceMigration: { state: "workspace" } });
  assert.equal(update.status, 200); noInternalFields(update.body);
  const me = await auth(request(server).get("/auth/me"), token); assert.equal(me.status, 200); assert.equal(me.body.venue, "Updated legacy venue");
  const created = await auth(request(server).post("/invitations"), token).send({ guestName: "Legacy Test Guest", greeting: "Hello", customMessage: "Synthetic local invitation." });
  assert.equal(created.status, 201); assert.equal(created.body.link, "/invite/legacy-test-guest");
  const invitation = await Invitation.findOne({ slug: "legacy-test-guest" });
  const publicResponse = await request(server).get("/invitations/slug/legacy-test-guest");
  assert.equal(publicResponse.status, 200); assert.equal(publicResponse.body.userId.venue, "Updated legacy venue"); noInternalFields(publicResponse.body);
  for (const attending of ["Yes", "No", "Yes"]) {
    const response = await request(server).post("/rsvps").send({ invitationId: invitation._id, guestName: "Legacy Test Guest", phone: "+2348000000000", attending, numberOfGuests: 1 });
    assert.equal(response.status, 201);
  }
  const list = await auth(request(server).get("/rsvps"), token); assert.equal(list.status, 200); assert.equal(list.body.length, 1); assert.equal(list.body[0].attending, "Yes");
  const stored = await User.findById(user._id).select("+defaultWorkspaceId +workspaceMigration");
  assert.equal(stored.defaultWorkspaceId, undefined); assert.equal(stored.workspaceMigration, undefined);
  assert.equal(await Workspace.countDocuments({ ownerUserId: user._id }), 0);
});
test("mapped account edits still use User; initial workspace content never becomes authority", async () => {
  const token = signedUp.accessToken;
  const response = await auth(request(server).put("/auth/me"), token).send({ weddingSite: { faq: { enabled: true, items: [{ question: "Authoritative?", answer: "User only." }] } } });
  assert.equal(response.status, 200); noInternalFields(response.body);
  const user = await User.findOne({ email: "signup@example.test" }).select("+defaultWorkspaceId +workspaceMigration");
  assert.equal(user.weddingSite.faq.items[0].answer, "User only.");
  assert.notEqual((await Workspace.findById(user.defaultWorkspaceId)).content.weddingSite?.faq?.items?.[0]?.answer, "User only.");
  assert.equal(user.workspaceMigration.state, "legacy");
});

test("identity-only owner can persist independent wedding and birthday drafts without receiving existing paid benefits", async () => {
  const { validateIdentityRegistration, validateEventCreation } = require("../utils/eventContracts");
  // Direct synthetic fixtures exercise Phase 1 contracts; no new signup/event routes exist yet.
  const identity = await validateIdentityRegistration({ displayName: "Synthetic Organizer", email: "identity-only@example.test", password });
  const owner = await User.create({ ...identity, password: await bcrypt.hash(identity.password, 10), tier: "pro", whatsappCloudExtraSends: 77 });
  assert.equal(owner.partner1Name, undefined); assert.equal(owner.defaultWorkspaceId, undefined);
  await assert.rejects(resolveDefaultWorkspace({ accountId: owner._id }), { status: 409, code: "LEGACY_WEDDING_REQUIRED" });
  const before = await User.collection.findOne({ _id: owner._id });
  const wedding = await Workspace.create({ ownerUserId: owner._id, ...await validateEventCreation({ type: "wedding", shared: { title: "Wedding" }, wedding: { partner1Name: "Alex", partner2Name: "Sam" } }) });
  const birthday = await Workspace.create({ ownerUserId: owner._id, ...await validateEventCreation({ type: "birthday", shared: { title: "Birthday" }, birthday: { organizerName: "Pat", honoreeName: "Robin" } }) });
  for (const workspace of [wedding, birthday]) {
    assert.equal(workspace.setupState, "draft"); assert.equal(workspace.entitlementPolicy, "none");
    assert.equal(workspace.isDefault, false); assert.equal(workspace.content, undefined);
    assert.equal((await resolveOwnedWorkspace({ accountId: owner._id, workspaceId: workspace._id })).authority, "workspace");
    const stranger = await User.findOne({ email: "parallel-0@example.test" });
    await assert.rejects(resolveOwnedWorkspace({ accountId: stranger._id, workspaceId: workspace._id }), { status: 404 });
  }
  assert.deepEqual(await User.collection.findOne({ _id: owner._id }), before);
  assert.equal(await Workspace.countDocuments({ ownerUserId: owner._id }), 2);
  assert.equal(birthday.wedding, undefined); assert.equal(birthday.birthday.honoreeName, "Robin");
});

let eventOwner, otherOwner, createdDraft, creationRetryKey;
const eventRequest = (method, path, owner = eventOwner) => auth(request(server)[method](path), owner.accessToken);
const draftInput = (title = "Birthday for Robin") => ({ type: "birthday", shared: { title } });
async function syntheticAccount(email) {
  const user = await User.create({ email, displayName: "Synthetic Organizer", accountMode: "events", password: await bcrypt.hash(password, 10) });
  return { ...require("../utils/accountSession").accountSession(user), _id: user._id };
}
test("identity registration is separate, concurrent duplicates preserve email uniqueness, and sessions stay identity-only", async () => {
  const input = { displayName: "Pat Organizer", email: "REGISTER@example.test", phone: "+2348000000000", password };
  const results = await Promise.all([request(server).post("/accounts/register").send(input), request(server).post("/accounts/register").send(input)]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 400]);
  const user = await User.findOne({ email: "register@example.test" });
  assert.equal(user.accountMode, "events"); assert.equal(await Workspace.countDocuments({ ownerUserId: user._id }), 0);
  eventOwner = results.find(r => r.status === 201).body;
  noInternalFields(eventOwner); assert.equal(eventOwner.user.partner1Name, undefined); assert.equal(eventOwner.user.tier, undefined);
  const claims = jwt.decode(eventOwner.accessToken); assert.equal(claims.weddingDate, undefined); assert.equal(claims.tier, undefined);
  const login = await request(server).post("/auth/login").send({ email: user.email, password });
  assert.equal(login.status, 200); assert.equal(login.body.user.accountMode, "events");
  const me = await eventRequest("get", "/auth/me"); assert.equal(me.status, 200); noInternalFields(me.body); assert.equal(me.body.registryAccountNumber, undefined);
  for (const extra of [{ displayName: "" }, { phone: "invalid" }, { role: "admin" }, { partner1Name: "Injected" }]) {
    assert.equal((await request(server).post("/accounts/register").send({ ...input, email: "invalid@example.test", ...extra })).status, 400);
  }
  assert.equal((await request(server).post("/accounts/register").send({ ...input, email: "signup@example.test" })).status, 400);
  otherOwner = await syntheticAccount("other-event-owner@example.test");
});
test("concurrent creation retries return one persisted draft, reject changed payloads, and scope keys to owners", async () => {
  creationRetryKey = crypto.randomUUID();
  const responses = await Promise.all(Array.from({ length: 6 }, () => eventRequest("post", "/events").set("Idempotency-Key", creationRetryKey).send(draftInput())));
  assert.equal(responses.filter(r => r.status === 201).length, 1);
  assert.equal(responses.filter(r => r.status === 200).length, 5);
  assert.equal(new Set(responses.map(r => r.body.event.id)).size, 1);
  createdDraft = responses[0].body.event;
  assert.equal((await eventRequest("post", "/events").set("Idempotency-Key", creationRetryKey).send(draftInput("Different"))).status, 409);
  assert.equal((await eventRequest("post", "/events").set("Idempotency-Key", "unsafe-key").send(draftInput())).status, 400);
  assert.equal((await eventRequest("post", "/events").set("Idempotency-Key", crypto.randomUUID()).send({ ...draftInput(), ownerUserId: otherOwner._id })).status, 400);
  assert.equal((await eventRequest("post", "/events", otherOwner).set("Idempotency-Key", creationRetryKey).send(draftInput())).status, 201);
  assert.equal(createdDraft.creationKey, undefined); assert.equal(createdDraft.entitlementPolicy, undefined);
});
test("five-draft limit is enforced during concurrent creation; cap is configurable and retries work at the cap", async () => {
  const owner = await syntheticAccount("draft-cap@example.test");
  const responses = await Promise.all(Array.from({ length: 8 }, (_, i) => eventRequest("post", "/events", owner).set("Idempotency-Key", crypto.randomUUID()).send(draftInput(`Party ${i}`))));
  assert.equal(responses.filter(r => r.status === 201).length, 5); assert.equal(responses.filter(r => r.status === 409).length, 3);
  assert.equal(await Workspace.countDocuments({ ownerUserId: owner._id }), 5);
  const smallOwner = await syntheticAccount("small-cap@example.test");
  process.env.MAX_UNFINISHED_EVENT_DRAFTS = "1";
  try {
    const key = crypto.randomUUID();
    const first = await eventRequest("post", "/events", smallOwner).set("Idempotency-Key", key).send(draftInput());
    assert.equal(first.status, 201);
    assert.equal((await eventRequest("post", "/events", smallOwner).set("Idempotency-Key", key).send(draftInput())).status, 200);
    assert.equal((await eventRequest("post", "/events", smallOwner).set("Idempotency-Key", crypto.randomUUID()).send(draftInput())).body.code, "DRAFT_LIMIT_REACHED");
    const complete = await eventRequest("put", `/events/${first.body.event.id}/setup`, smallOwner).send({ revision: 0, complete: true,
      shared: { title: "Completed birthday", eventDate: "2027-05-01", timezone: "Africa/Lagos", locationState: "to_be_announced" },
      birthday: { honoreeName: "Robin", organizerName: "Pat" } });
    assert.equal(complete.status, 200);
    assert.equal((await eventRequest("post", "/events", smallOwner).set("Idempotency-Key", crypto.randomUUID()).send(draftInput("Next party"))).status, 201);
  } finally { delete process.env.MAX_UNFINISHED_EVENT_DRAFTS; }
});
test("interrupted setup resumes, invalid completion preserves draft, and completed birthday is an unpublished summary", async () => {
  const path = `/events/${createdDraft.id}/setup`;
  const saved = await eventRequest("put", path).send({ revision: 0, complete: false, shared: { title: "Robin's birthday" }, birthday: { honoreeName: "Robin" } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body)); assert.equal(saved.body.event.revision, 1);
  const resumed = await eventRequest("get", `/events/${createdDraft.id}`);
  assert.equal(resumed.body.event.birthday.honoreeName, "Robin"); assert.equal(resumed.body.event.setupState, "draft");
  const invalid = await eventRequest("put", path).send({ revision: 1, complete: true, shared: { title: "Robin's birthday" }, birthday: { honoreeName: "Robin" } });
  assert.equal(invalid.status, 400); assert.ok(invalid.body.fields.some(f => f.path === "shared.eventDate"));
  assert.equal((await eventRequest("get", `/events/${createdDraft.id}`)).body.event.revision, 1);
  const completed = await eventRequest("put", path).send({ revision: 1, complete: true,
    shared: { title: "Robin's birthday", eventDate: "2027-05-01", timezone: "Africa/Lagos", locationState: "to_be_announced" }, birthday: { honoreeName: "Robin", organizerName: "Pat" } });
  assert.equal(completed.status, 200); assert.equal(completed.body.event.setupState, "ready"); assert.equal(completed.body.event.wedding, undefined);
  const replay = await eventRequest("post", "/events").set("Idempotency-Key", creationRetryKey).send(draftInput());
  assert.equal(replay.status, 200); assert.equal(replay.body.event.setupState, "ready");
  const stored = await Workspace.findById(createdDraft.id); assert.equal(stored.entitlementPolicy, "none"); assert.equal(stored.content, undefined);
});
test("authorization, stale updates and legacy boundaries fail closed without changing balances", async () => {
  assert.equal((await request(server).get("/events")).status, 401);
  assert.equal((await eventRequest("get", `/events/${createdDraft.id}`, otherOwner)).status, 404);
  assert.equal((await eventRequest("put", `/events/${createdDraft.id}/setup`, otherOwner).send({ revision: 2, complete: false })).status, 404);
  const weddingResponse = await eventRequest("post", "/events").set("Idempotency-Key", crypto.randomUUID()).send({ type: "wedding", shared: { title: "Alex & Sam" } });
  const wedding = weddingResponse.body.event; assert.equal(weddingResponse.status, 201);
  const payload = { revision: 0, complete: false, shared: { title: "Wedding updated" }, wedding: { partner1Name: "Alex" } };
  const races = await Promise.all([eventRequest("put", `/events/${wedding.id}/setup`).send(payload), eventRequest("put", `/events/${wedding.id}/setup`).send(payload)]);
  assert.deepEqual(races.map(r => r.status).sort(), [200, 409], JSON.stringify(races.map(r => r.body)));
  assert.equal((await eventRequest("put", `/events/${wedding.id}/setup`).send({ ...payload, revision: 1, birthday: { honoreeName: "Wrong" } })).status, 400);
  const weddingComplete = await eventRequest("put", `/events/${wedding.id}/setup`).send({ revision: 1, complete: true,
    shared: { title: "Alex & Sam", eventDate: "2027-06-01", timezone: "Africa/Lagos", locationState: "specified", locationName: "Event hall" },
    wedding: { partner1Name: "Alex", partner2Name: "Sam" } });
  assert.equal(weddingComplete.status, 200); assert.equal(weddingComplete.body.event.setupState, "ready");
  const owner = await User.findOne({ email: "register@example.test" });
  const forgedClaimsToken = jwt.sign({ id: owner._id, accountMode: "legacy", role: "admin" }, process.env.JWT_SECRET);
  for (const [method, path] of [["put", "/auth/me"], ["post", "/auth/upgrade"], ["get", "/auth/check-in-pin"], ["post", "/invitations"]]) {
    assert.equal((await auth(request(server)[method](path), forgedClaimsToken).send({ tier: "pro", partner1Name: "Injected" })).status, 403);
  }
  const after = await User.findById(owner._id); assert.equal(after.tier, "unpaid"); assert.equal(after.partner1Name, undefined);
  assert.equal(after.whatsappCloudExtraSends, 0);
  const guestRead = await eventRequest("get", "/invitations/slug/legacy-test-guest");
  assert.equal(guestRead.status, 200, "A signed-in new account must still be able to open a legacy guest invitation.");
  const list = await eventRequest("get", "/events"); assert.equal(list.body.events.length, 2); assert.equal(list.body.legacyWedding, false);
});
