const http = require("node:http");
const express = require("express");
const request = require("supertest");
const { allowTestServer } = require("./setup.cjs");

// Milestone 5: the development elevation route is retired. No request can make
// an account an admin, in any environment.
jest.mock("../models/User", () => ({ findOne: jest.fn(), findById: jest.fn() }));
jest.mock("../utils/email", () => ({}));
jest.mock("axios", () => ({}));
jest.mock("cloudinary", () => ({ v2: { config: jest.fn() } }));
jest.mock("../utils/whatsappCredits", () => ({}));

const User = require("../models/User");
const authRoutes = require("../routes/authRoutes");

describe("retired development admin seeding", () => {
  let server;
  let previousNodeEnv;
  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/auth", authRoutes);
    server = http.createServer(app);
    allowTestServer(server);
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  });
  beforeEach(() => { previousNodeEnv = process.env.NODE_ENV; User.findOne.mockReset(); });
  afterEach(() => { if (previousNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousNodeEnv; });
  afterAll(async () => { if (server?.listening) await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))); });

  test.each(["development", "production", "test"])("never elevates an account (NODE_ENV=%s)", async (env) => {
    process.env.NODE_ENV = env;
    const response = await request(server).post("/api/auth/make-admin-dev").send({ email: "someone@example.test" });
    expect(response.status).toBe(410);
    expect(response.body.code).toBe("ADMIN_GRANT_RETIRED");
    expect(User.findOne).not.toHaveBeenCalled();
  });
});
