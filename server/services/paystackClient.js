const axios = require("axios");
const crypto = require("node:crypto");

// Thin Paystack HTTP adapter using the same secret, endpoints, mode check and
// HMAC-SHA512 webhook signature as the existing legacy checkout in
// routes/authRoutes.js. Tests and the synthetic QA harness replace the
// adapter so no request ever leaves the machine.
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
function secretKey() {
  const key = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!key || !/^sk_(test|live)_/.test(key)) throw fail(503, "Payments are temporarily unavailable. Nothing has been charged.");
  return key;
}
const mode = (key) => key.startsWith("sk_test_") ? "test" : "live";
const realAdapter = {
  configured: () => /^sk_(test|live)_/.test(process.env.PAYSTACK_SECRET_KEY?.trim() || ""),
  mode: () => mode(secretKey()),
  secret: secretKey,
  // split (online gifts only): { subaccount, transactionCharge, bearer }. The flat
  // transaction charge goes to VowLink; the rest of the requested amount to the subaccount.
  async initialize({ email, amount, reference, metadata, callbackUrl, split }) {
    const key = secretKey();
    let response;
    try {
      response = await axios.post("https://api.paystack.co/transaction/initialize",
        { email, amount, currency: "NGN", reference, metadata, callback_url: callbackUrl,
          ...(split ? { subaccount: split.subaccount, transaction_charge: split.transactionCharge, bearer: split.bearer } : {}) },
        { headers: { Authorization: `Bearer ${key}` }, timeout: 15000 });
    } catch (error) {
      // Paystack refuses some addresses (for example reserved domains such as .test).
      const message = String(error.response?.data?.message || "");
      if (error.response?.status === 400 && /email/i.test(message)) {
        throw fail(400, "Paystack could not accept the email address on your account. Update it in your account settings to a regular email address, then try again. Nothing has been charged.", "CHECKOUT_EMAIL_INVALID");
      }
      throw fail(502, "Could not start checkout. Nothing has been charged. Please retry.");
    }
    const data = response.data?.data;
    if (response.data?.status !== true || data?.reference !== reference || !data.access_code ||
        !/^https:\/\/checkout\.paystack\.com\/[a-zA-Z0-9_-]+$/.test(data.authorization_url || "")) {
      throw fail(502, "Could not start checkout. Nothing has been charged. Please retry.");
    }
    return { authorizationUrl: data.authorization_url, accessCode: data.access_code };
  },
  async verify(reference) {
    const key = secretKey();
    let response;
    try {
      response = await axios.get(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        { headers: { Authorization: `Bearer ${key}` }, timeout: 15000 });
    } catch (error) {
      const unknown = [400, 404].includes(error.response?.status) && /reference not found/i.test(String(error.response.data?.message || ""));
      throw fail(502, "Could not confirm the payment yet. Please check again shortly.", unknown ? "TRANSACTION_NOT_FOUND" : undefined);
    }
    if (response.data?.status !== true || !response.data.data) throw fail(502, "Could not confirm the payment yet. Please check again shortly.");
    return response.data.data;
  },
  // Every refund on one payment. Paystack only filters by its own transaction id.
  async refunds(transactionId) {
    const list = await call("get", `/refund?transaction=${encodeURIComponent(transactionId)}&perPage=100`, undefined, "Could not check the refund yet. Please check again shortly.");
    return Array.isArray(list) ? list : [];
  },
};
// Payout accounts for online gifts (Paystack subaccounts). Paystack's own messages are
// not passed on: they can name the account holder or say why Paystack refused.
async function call(method, path, body, failure) {
  const key = secretKey();
  try {
    const response = await axios({ method, url: `https://api.paystack.co${path}`, data: body, headers: { Authorization: `Bearer ${key}` }, timeout: 15000 });
    if (response.data?.status !== true) throw new Error("Paystack refused the request.");
    return response.data.data;
  } catch (error) {
    const status = error.response?.status;
    console.warn(`[PAYSTACK] ${method.toUpperCase()} ${path.split("?")[0]} failed (${status || "network"}).`);
    // Over Paystack's request limit (test mode allows only a few account lookups a day): the details may be fine.
    if (status === 429) throw fail(429, "Paystack has reached its limit for now. Nothing was changed. Please try again later.", "PAYSTACK_LIMIT_REACHED");
    throw fail(status === 400 || status === 422 ? 400 : 502, failure, status === 403 ? "PAYSTACK_FEATURE_UNAVAILABLE" : undefined);
  }
}
Object.assign(realAdapter, {
  listBanks: () => call("get", "/bank?country=nigeria&currency=NGN&perPage=100", undefined, "Could not load the list of banks. Please retry."),
  resolveAccount: ({ accountNumber, bankCode }) => call("get", `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
    undefined, "We could not find that account. Check the bank and the account number."),
  createSubaccount: ({ businessName, bankCode, accountNumber, percentageCharge, description }) => call("post", "/subaccount",
    { business_name: businessName, settlement_bank: bankCode, account_number: accountNumber, percentage_charge: percentageCharge, description },
    "Paystack could not set up this payout account. Nothing was changed. Please retry later."),
  // The only way to learn is_verified later: Paystack's subaccount list leaves it out.
  fetchSubaccount: (code) => call("get", `/subaccount/${encodeURIComponent(code)}`, undefined, "Could not check this payout account with Paystack. Please retry."),
  // settlement_bank, as in create: checked in test mode on 1 January 2027 and in Paystack's API description.
  updateSubaccount: (code, { businessName, bankCode, accountNumber }) => call("put", `/subaccount/${encodeURIComponent(code)}`,
    { business_name: businessName, settlement_bank: bankCode, account_number: accountNumber },
    "Paystack could not change this payout account. Nothing was changed. Please retry later."),
});
let adapter = realAdapter;
const paystack = () => adapter;
const setPaystackAdapter = (replacement) => { adapter = replacement || realAdapter; };
// Same signature scheme as the legacy webhook (HMAC-SHA512 of the JSON body).
function validWebhookSignature(payload, signature, key) {
  if (typeof signature !== "string" || !/^[a-f0-9]{128}$/.test(signature)) return false;
  const expected = crypto.createHmac("sha512", key).update(typeof payload === "string" ? payload : JSON.stringify(payload)).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}
module.exports = { paystack, setPaystackAdapter, validWebhookSignature, realAdapter };
