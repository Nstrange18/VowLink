const { splitCharge, matchPrice, maxCustomerFeeKobo } = require("../utils/paystackAmount");
jest.mock("axios", () => ({ get: jest.fn(), post: jest.fn() }));
const axios = require("axios");

describe("splitCharge / matchPrice", () => {
  test("business-paid fee: amount equals requested_amount", () => {
    expect(splitCharge({ amount: 150000, requested_amount: 150000, fees: 2250 })).toMatchObject({ status: "ok", baseKobo: 150000, feeKobo: 0, feePaidBy: "business" });
    expect(matchPrice({ amount: 150000, requested_amount: 150000, fees: 2250 }, 150000)).toBe("match");
  });
  test("customer-paid fee: real Paystack test response for Classic", () => {
    const tx = { amount: 152285, requested_amount: 150000, fees: 2285 };
    expect(splitCharge(tx)).toMatchObject({ status: "ok", baseKobo: 150000, feeKobo: 2285, feePaidBy: "customer" });
    expect(matchPrice(tx, 150000)).toBe("match");
    expect(matchPrice(tx, 200000)).toBe("mismatch");
  });
  test.each([
    ["underpaid", { amount: 149000, requested_amount: 150000, fees: 0 }],
    ["fee does not explain the excess", { amount: 160000, requested_amount: 150000, fees: 2285 }],
    ["fee missing", { amount: 152285, requested_amount: 150000 }],
    ["fee above any Paystack fee", { amount: 150000 + maxCustomerFeeKobo(150000) + 1, requested_amount: 150000, fees: maxCustomerFeeKobo(150000) + 1 }],
    ["string requested amount", { amount: 152285, requested_amount: "150000", fees: 2285 }],
    ["fractional amount", { amount: 152285.5, requested_amount: 150000, fees: 2285.5 }],
    ["zero amount", { amount: 0, requested_amount: 0, fees: 0 }],
    ["missing amount", { requested_amount: 150000, fees: 0 }],
  ])("%s is never a match", (_label, tx) => { expect(matchPrice(tx, 150000)).toBe("mismatch"); });
  test("without fee details only an exact amount matches; a larger one needs confirmation", () => {
    expect(matchPrice({ amount: 150000 }, 150000)).toBe("match");
    expect(matchPrice({ amount: 152285 }, 150000)).toBe("incomplete");
    expect(matchPrice({ amount: 149999 }, 150000)).toBe("mismatch");
  });
  test("the fee bound covers Paystack's local and international card fees passed to the customer", () => {
    for (const price of [150000, 200000, 500000, 1200000, 2200000]) {
      const local = Math.ceil((price + 10000) / 0.985) - price;
      const international = Math.ceil((price + 10000) / 0.961) - price;
      expect(local).toBeLessThanOrEqual(maxCustomerFeeKobo(price));
      expect(international).toBeLessThanOrEqual(maxCustomerFeeKobo(price));
    }
  });
});

describe("checkout start errors", () => {
  const { paystack } = require("../services/paystackClient");
  let prior;
  beforeEach(() => { prior = process.env.PAYSTACK_SECRET_KEY; process.env.PAYSTACK_SECRET_KEY = "sk_test_synthetic_only"; axios.post.mockReset(); axios.get.mockReset(); });
  afterEach(() => { if (prior === undefined) delete process.env.PAYSTACK_SECRET_KEY; else process.env.PAYSTACK_SECRET_KEY = prior; });
  const init = () => paystack().initialize({ email: "owner@example.test", amount: 150000, reference: "vowlink-event-x", metadata: {}, callbackUrl: "http://localhost:5173/x" });
  test("an email Paystack refuses gets a clear, actionable message", async () => {
    axios.post.mockRejectedValue(Object.assign(new Error("Request failed with status code 400"), { status: 400, response: { status: 400, data: { status: false, message: "\"email\" must be a valid email" } } }));
    await expect(init()).rejects.toMatchObject({ status: 400, code: "CHECKOUT_EMAIL_INVALID", message: expect.stringContaining("could not accept the email address") });
  });
  test("other provider errors never leak the raw provider message", async () => {
    axios.post.mockRejectedValue(Object.assign(new Error("Request failed with status code 401"), { status: 401, response: { status: 401, data: { message: "Invalid key" } } }));
    await expect(init()).rejects.toMatchObject({ status: 502, message: "Could not start checkout. Nothing has been charged. Please retry." });
    axios.get.mockRejectedValue(new Error("socket hang up"));
    await expect(paystack().verify("vowlink-event-x")).rejects.toMatchObject({ status: 502 });
  });
});
