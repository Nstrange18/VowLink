const http = require("node:http");
const express = require("express");
const request = require("supertest");
const { allowTestServer } = require("./setup.cjs");
jest.mock("../models/User", () => ({ findById: jest.fn(), findOne: jest.fn() }));
jest.mock("../middleware/auth", () => ({ protect: (req, _res, next) => { req.user = { id: "synthetic-owner", email: "owner@example.test" }; next(); } }));
jest.mock("axios", () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock("cloudinary", () => ({ v2: { config: jest.fn() } }));
jest.mock("../utils/email", () => ({}));
const mongoose = require("mongoose");
const User = require("../models/User");
const router = require("../routes/authRoutes");
const names = ["NODE_ENV", "ALLOW_DEV_PAYMENT_BYPASS"];
let server, user, prior;
beforeAll(async () => {
  const app = express(); app.use(express.json()); app.use("/api/auth", router);
  server = http.createServer(app); allowTestServer(server);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
});
beforeEach(() => {
  prior = names.map(n => process.env[n]);
  user = { _id: "synthetic-owner", email: "owner@example.test", tier: "unpaid", save: jest.fn().mockResolvedValue() };
  User.findById.mockReset().mockResolvedValue(user);
});
afterEach(() => { names.forEach((n, i) => { if (prior[i] === undefined) delete process.env[n]; else process.env[n] = prior[i]; }); delete mongoose.connection.host; });
afterAll(async () => { await new Promise(resolve => server.close(resolve)); });

const setup = ({ env, flag, host }) => {
  if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env;
  if (flag === undefined) delete process.env.ALLOW_DEV_PAYMENT_BYPASS; else process.env.ALLOW_DEV_PAYMENT_BYPASS = flag;
  mongoose.connection.host = host; // the host this server is connected to
};
const blocked = [
  ["NODE_ENV unset (the old loophole)", { env: undefined, flag: "true", host: "127.0.0.1" }],
  ["production", { env: "production", flag: "true", host: "127.0.0.1" }],
  ["development without the opt-in flag", { env: "development", flag: undefined, host: "127.0.0.1" }],
  ["development connected to Atlas", { env: "development", flag: "true", host: "cluster0-shard-00-00.example.mongodb.net" }],
];
test.each(blocked)("free plan change is refused: %s", async (_label, config) => {
  setup(config);
  const free = await request(server).post("/api/auth/upgrade").send({ tier: "pro" });
  const mock = await request(server).post("/api/auth/upgrade/verify").send({ tier: "pro", reference: "MOCK-synthetic" });
  expect(free.status).toBe(403);
  expect(mock.status).toBe(403);
  expect(user.save).not.toHaveBeenCalled();
  expect(user.tier).toBe("unpaid");
});
test("local development with the opt-in flag keeps the developer shortcut", async () => {
  setup({ env: "development", flag: "true", host: "127.0.0.1" });
  const response = await request(server).post("/api/auth/upgrade").send({ tier: "pro" });
  expect(response.status).toBe(200);
  expect(user.tier).toBe("pro");
});
