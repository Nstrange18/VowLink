jest.mock("../models/User", () => ({ find: jest.fn(), findOneAndUpdate: jest.fn(), updateOne: jest.fn() }));
const safety = require("../utils/runtimeSafety");
const names = ["NODE_ENV", "ENABLE_SCHEDULED_EMAILS", "EMAIL_DELIVERY", "PAYSTACK_SECRET_KEY", "MONGO_URI", "ALLOW_REMOTE_DEV_DATABASE"];
let prior;
beforeEach(() => { prior = names.map(n => process.env[n]); });
afterEach(() => { names.forEach((n, i) => { if (prior[i] === undefined) delete process.env[n]; else process.env[n] = prior[i]; }); jest.restoreAllMocks(); });

test.each([
  ["production", undefined, true],
  ["development", undefined, false],
  [undefined, undefined, false],
  ["development", "true", true],
  ["production", "false", false],
])("scheduled emails with NODE_ENV=%s and ENABLE_SCHEDULED_EMAILS=%s -> %s", (env, flag, expected) => {
  if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env;
  if (flag === undefined) delete process.env.ENABLE_SCHEDULED_EMAILS; else process.env.ENABLE_SCHEDULED_EMAILS = flag;
  expect(safety.scheduledEmailsEnabled()).toBe(expected);
});

test.each([["production", undefined, "live"], ["development", undefined, "log"], [undefined, undefined, "log"], ["development", "allowlist", "allowlist"], ["production", "nonsense", "live"]])(
  "email delivery with NODE_ENV=%s and EMAIL_DELIVERY=%s -> %s", (env, mode, expected) => {
    if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env;
    if (mode === undefined) delete process.env.EMAIL_DELIVERY; else process.env.EMAIL_DELIVERY = mode;
    expect(safety.emailDeliveryMode()).toBe(expected);
  });

test("a non-production server refuses a live Paystack key, production accepts it", () => {
  process.env.MONGO_URI = "mongodb://127.0.0.1:27017/vowlink";
  process.env.PAYSTACK_SECRET_KEY = "sk_live_synthetic";
  delete process.env.NODE_ENV;
  expect(() => safety.assertSafeRuntime()).toThrow(expect.objectContaining({ code: "UNSAFE_NON_PRODUCTION_CONFIG" }));
  try { safety.assertSafeRuntime(); } catch (error) { expect(error.message).not.toContain("sk_live_synthetic"); }
  process.env.NODE_ENV = "production";
  expect(() => safety.assertSafeRuntime()).not.toThrow();
  process.env.NODE_ENV = "development"; process.env.PAYSTACK_SECRET_KEY = "sk_test_synthetic";
  expect(() => safety.assertSafeRuntime()).not.toThrow();
});

test("the wedding-day scheduler does not start where scheduled emails are off", () => {
  const { startWeddingDayScheduler } = require("../services/weddingDayEmails");
  const User = require("../models/User");
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  const timer = jest.spyOn(global, "setInterval");
  process.env.NODE_ENV = "development"; delete process.env.ENABLE_SCHEDULED_EMAILS;
  expect(startWeddingDayScheduler()).toBeNull();
  expect(User.find).not.toHaveBeenCalled();
  expect(timer).not.toHaveBeenCalled();
});

test("a non-production server refuses a remote database unless deliberately allowed", () => {
  process.env.PAYSTACK_SECRET_KEY = "sk_test_synthetic"; delete process.env.ALLOW_REMOTE_DEV_DATABASE;
  process.env.NODE_ENV = "development";
  process.env.MONGO_URI = "mongodb+srv://synthetic-user:synthetic-pass@cluster0.example.mongodb.net/VowLink";
  let message = "";
  try { safety.assertSafeRuntime(); } catch (error) { message = error.message; }
  expect(message).toContain("remote database");
  expect(message).not.toContain("synthetic-pass");
  expect(message).not.toContain("cluster0");
  process.env.ALLOW_REMOTE_DEV_DATABASE = "true";
  expect(() => safety.assertSafeRuntime()).not.toThrow();
  delete process.env.ALLOW_REMOTE_DEV_DATABASE;
  process.env.MONGO_URI = "mongodb://127.0.0.1:27027/vowlink_local?replicaSet=vowlink-local-27027";
  expect(() => safety.assertSafeRuntime()).not.toThrow();
  process.env.NODE_ENV = "production"; process.env.MONGO_URI = "mongodb+srv://u:p@cluster0.example.mongodb.net/VowLink";
  expect(() => safety.assertSafeRuntime()).not.toThrow();
});
