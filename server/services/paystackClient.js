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
  async initialize({ email, amount, reference, metadata, callbackUrl }) {
    const key = secretKey();
    let response;
    try {
      response = await axios.post("https://api.paystack.co/transaction/initialize",
        { email, amount, currency: "NGN", reference, metadata, callback_url: callbackUrl },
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
    } catch {
      throw fail(502, "Could not confirm the payment yet. Please check again shortly.");
    }
    if (response.data?.status !== true || !response.data.data) throw fail(502, "Could not confirm the payment yet. Please check again shortly.");
    return response.data.data;
  },
};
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
