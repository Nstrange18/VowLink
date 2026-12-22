// Real MongoDB tests for the one-time welcome (21 December 2026).
// Run from server/: node --test integration/welcome-tour-replica.test.cjs
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
Object.assign(process.env, { NODE_ENV: "test", JWT_SECRET: crypto.randomBytes(32).toString("hex"), JWT_REFRESH_SECRET: crypto.randomBytes(32).toString("hex") });
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const express = require("express");
const request = require("supertest");
const { startLocalReplica } = require("../scripts/local-replica.cjs");
const { launchAt } = require("../utils/welcomeTour");
const LAUNCH = "2026-12-21T09:00:00Z";
let replica, app, User;
const token = (user) => `Bearer ${jwt.sign({ id: user._id }, process.env.JWT_SECRET)}`;
const get = async (user) => (await request(app).get("/accounts/welcome").set("Authorization", token(user)).expect(200)).body;
const account = async (email, createdAt, extra = {}) => {
  const user = await User.create({ email, password: "synthetic-hash", partner1Name: "Ada", partner2Name: "Tobi", weddingDate: new Date("2031-06-01T00:00:00Z"), ...extra });
  await User.collection.updateOne({ _id: user._id }, createdAt ? { $set: { createdAt: new Date(createdAt) } } : { $unset: { createdAt: "" } });
  return user;
};
before(async () => {
  replica = await startLocalReplica({ database: "vowlink_welcome_integration" });
  await mongoose.connect(replica.uri, { serverSelectionTimeoutMS: 10000 });
  User = require("../models/User"); await User.init();
  app = express(); app.use(express.json()); app.use("/accounts", require("../routes/accountRoutes"));
}, { timeout: 60000 });
after(async () => { await mongoose.disconnect(); await replica?.stop(); });
beforeEach(() => { process.env.WELCOME_TOUR_LAUNCH_AT = LAUNCH; });

test("an existing couple sees it once, on every device, and can still replay it", async () => {
  const user = await account("old@example.test", "2026-05-01T00:00:00Z");
  assert.deepEqual(await get(user), { available: true, show: true, wedding: true });
  await request(app).post("/accounts/welcome/seen").set("Authorization", token(user)).expect(204);
  const first = (await User.findById(user._id)).welcomeSeenAt;
  assert.deepEqual(await get(user), { available: true, show: false, wedding: true });
  await request(app).post("/accounts/welcome/seen").set("Authorization", token(user)).expect(204);
  assert.equal(+(await User.findById(user._id)).welcomeSeenAt, +first);
});
test("new accounts never see it", async () => {
  assert.deepEqual(await get(await account("new@example.test", "2026-12-21T09:00:01Z")), { available: false, show: false, wedding: true });
});
test("an account without a stored creation date is dated by its id", async () => {
  process.env.WELCOME_TOUR_LAUNCH_AT = "2020-01-01T00:00:00Z";
  assert.equal((await get(await account("undated@example.test", null))).show, false);
});
test("hidden until a launch time is set and reached", async () => {
  const user = await account("early@example.test", "2026-05-01T00:00:00Z");
  for (const value of ["", "soon", "2026-12-21", "2026-12-21T09:00", "2999-01-01T00:00:00Z"]) {
    process.env.WELCOME_TOUR_LAUNCH_AT = value;
    assert.equal((await get(user)).available, false, value);
  }
  assert.equal(launchAt("2026-12-21T10:00:00+01:00"), Date.parse(LAUNCH));
});
test("an events account needs an event, and the suspended see nothing", async () => {
  const events = await account("events@example.test", "2026-05-01T00:00:00Z", { accountMode: "events", displayName: "Synthetic", partner1Name: undefined, partner2Name: undefined, weddingDate: undefined });
  assert.equal((await get(events)).show, false);
  await require("../models/EventWorkspace").collection.insertOne({ ownerUserId: events._id, type: "party" });
  assert.deepEqual(await get(events), { available: true, show: true, wedding: false });
  assert.equal((await get(await account("held@example.test", "2026-05-01T00:00:00Z", { accountStatus: { state: "suspended" } }))).show, false);
});
test("signed-out requests are refused", async () => {
  await request(app).get("/accounts/welcome").expect(401);
  await request(app).post("/accounts/welcome/seen").expect(401);
});
