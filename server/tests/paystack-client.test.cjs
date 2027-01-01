jest.mock("axios", () => jest.fn());
const axios = require("axios");
const http = require("node:http");
const express = require("express");
const request = require("supertest");
const jwt = require("jsonwebtoken");
const { allowTestServer } = require("./setup.cjs");
const { realAdapter } = require("../services/paystackClient");
const giftRoutes = require("../routes/giftRoutes");

const refuse = (status, message) => axios.mockImplementation(async ({ url }) => {
  if (url.includes("/bank?")) return { data: { status: true, data: [{ name: "Zenith Bank", code: "057", active: true, currency: "NGN" }] } };
  throw Object.assign(new Error("Request failed"), { response: { status, data: { status: false, message } } });
});
const LIMIT = "Test mode daily limit of 3 live bank resolves exceeded. Use test bank codes 001 or upgrade to live mode.";
const details = { accountNumber: "0000000000", bankCode: "057" };

beforeEach(() => {
  process.env.PAYSTACK_SECRET_KEY = "sk_test_synthetic";
  process.env.ONLINE_GIFTS_ENABLED = "true";
  jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { delete process.env.PAYSTACK_SECRET_KEY; delete process.env.ONLINE_GIFTS_ENABLED; });

test("Paystack's lookup limit asks to try again later, not to check the account", async () => {
  refuse(429, LIMIT);
  await expect(realAdapter.resolveAccount(details)).rejects.toMatchObject({ status: 429, code: "PAYSTACK_LIMIT_REACHED", message: expect.stringMatching(/try again later/i) });
});
test("an account Paystack does not know still asks to check the bank and number", async () => {
  refuse(422, "Could not resolve account name");
  await expect(realAdapter.resolveAccount(details)).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/could not find that account/i) });
});
test("changing a payout account sends the bank as settlement_bank, and verification is read from the account itself", async () => {
  axios.mockImplementation(async () => ({ data: { status: true, data: { subaccount_code: "ACCT_x1", is_verified: false } } }));
  await expect(realAdapter.updateSubaccount("ACCT_x1", { businessName: "Ada & Tobi", ...details })).resolves.toMatchObject({ is_verified: false });
  expect(axios).toHaveBeenLastCalledWith(expect.objectContaining({ method: "put", url: "https://api.paystack.co/subaccount/ACCT_x1", data: { business_name: "Ada & Tobi", settlement_bank: "057", account_number: "0000000000" } }));
  await realAdapter.fetchSubaccount("ACCT_x1");
  expect(axios).toHaveBeenLastCalledWith(expect.objectContaining({ method: "get", url: "https://api.paystack.co/subaccount/ACCT_x1", data: undefined }));
});
test("only a payment Paystack has never heard of is marked as not found", async () => {
  axios.get = jest.fn().mockRejectedValue(Object.assign(new Error("x"), { response: { status: 400, data: { status: false, message: "Transaction reference not found." } } }));
  await expect(realAdapter.verify("vowlink-gift-x")).rejects.toMatchObject({ status: 502, code: "TRANSACTION_NOT_FOUND" });
  axios.get.mockRejectedValue(Object.assign(new Error("x"), { response: { status: 500, data: {} } }));
  expect((await realAdapter.verify("vowlink-gift-x").catch((error) => error)).code).toBeUndefined();
});
test("the payout form's account check passes the limit message on to the couple", async () => {
  refuse(429, LIMIT);
  const app = express(); app.use(express.json()); app.use("/gifts", giftRoutes);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  allowTestServer(server);
  try {
    const token = jwt.sign({ id: "64b000000000000000000001", email: "qa@example.com", role: "user" }, process.env.JWT_SECRET);
    const response = await request(server).post("/gifts/payout-account/check").set("Authorization", `Bearer ${token}`).send(details);
    expect(response.status).toBe(429);
    expect(response.body).toEqual({ message: "Paystack has reached its limit for now. Nothing was changed. Please try again later.", code: "PAYSTACK_LIMIT_REACHED" });
  } finally { await new Promise((resolve) => server.close(resolve)); }
});
