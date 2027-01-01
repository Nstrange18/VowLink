const bcrypt = require("bcryptjs");
const PayoutAccount = require("../models/PayoutAccount");
const User = require("../models/User");
const { paystack } = require("./paystackClient");
const { VOWLINK_FEE_PERCENT } = require("../utils/giftFees");

// A couple's payout account for online gifts: a Paystack subaccount that Paystack pays
// directly. VowLink never holds the couple's money. The couple confirms the account name
// Paystack returns before anything is created, and changing it later needs their
// password again and emails the account owner.
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const on = (value) => /^(true|1|yes|on)$/i.test(String(value ?? "").trim());
const onlineGiftsEnabled = () => on(process.env.ONLINE_GIFTS_ENABLED);
function requireEnabled() {
  if (!onlineGiftsEnabled()) throw fail(404, "Online gifts are not available yet.", "ONLINE_GIFTS_OFF");
}
const sameName = (a, b) => String(a || "").trim().replace(/\s+/g, " ").toLowerCase() === String(b || "").trim().replace(/\s+/g, " ").toLowerCase();

let bankCache = null;
async function banks() {
  requireEnabled();
  if (bankCache && bankCache.expires > Date.now() && bankCache.mode === paystack().mode()) return bankCache.list;
  const raw = await paystack().listBanks();
  const seen = new Set();
  const list = (Array.isArray(raw) ? raw : [])
    .filter((bank) => bank && bank.active !== false && bank.is_deleted !== true && (!bank.currency || bank.currency === "NGN") && typeof bank.code === "string" && typeof bank.name === "string")
    .filter((bank) => !seen.has(bank.code) && seen.add(bank.code))
    .map((bank) => ({ code: bank.code, name: bank.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  bankCache = { list, mode: paystack().mode(), expires: Date.now() + 6 * 60 * 60 * 1000 };
  return list;
}
const resetBankCache = () => { bankCache = null; };

function accountInput(input, allowed) {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some((key) => !allowed.includes(key))) throw fail(400, "Unexpected request fields.");
  const accountNumber = typeof input.accountNumber === "string" ? input.accountNumber.replace(/[\s-]/g, "") : "";
  if (!/^\d{10}$/.test(accountNumber)) throw fail(400, "Enter the 10-digit account number (NUBAN).");
  if (typeof input.bankCode !== "string" || !/^[0-9A-Za-z-]{2,20}$/.test(input.bankCode)) throw fail(400, "Choose your bank.");
  return { accountNumber, bankCode: input.bankCode };
}
async function resolve({ accountNumber, bankCode }) {
  const bank = (await banks()).find((item) => item.code === bankCode);
  if (!bank) throw fail(400, "Choose your bank from the list.");
  const result = await paystack().resolveAccount({ accountNumber, bankCode });
  const accountName = String(result?.account_name || "").trim();
  if (!accountName || String(result?.account_number || accountNumber) !== accountNumber) throw fail(400, "We could not find that account. Check the bank and the account number.");
  return { bank, accountName };
}

const view = (account) => account ? { configured: true, bankName: account.bankName, accountName: account.accountName, last4: account.last4,
  mode: account.mode, verified: account.verified === true, updatedAt: account.updatedAt } : { configured: false };
async function current(userId) {
  return PayoutAccount.findOne({ userId, mode: paystack().mode() });
}
async function overview(userId) {
  return { enabled: onlineGiftsEnabled(), feePercent: VOWLINK_FEE_PERCENT, account: onlineGiftsEnabled() && paystack().configured() ? view(await current(userId)) : { configured: false } };
}

// Step 1: the couple enters bank and number; Paystack returns the account name to confirm.
async function check(userId, input) {
  requireEnabled();
  const values = accountInput(input, ["bankCode", "accountNumber"]);
  const { bank, accountName } = await resolve(values);
  return { bankName: bank.name, accountName, last4: values.accountNumber.slice(-4) };
}

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
async function notifyChange(user, account) {
  try {
    const { sendTransactionalEmail } = require("./transactionalEmail");
    await sendTransactionalEmail({ to: user.email, subject: "Your VowLink gift payout account was changed",
      html: `<p>Hello,</p><p>The bank account that receives your online gifts on VowLink was just changed to <b>${escapeHtml(account.bankName)}</b>, account ending <b>${account.last4}</b>.</p>
<p>If you did not make this change, sign in and change it back, then contact VowLink support straight away.</p>` });
  } catch (error) {
    console.warn("[PAYOUT ACCOUNT] Change email not sent:", error.code || error.message);
  }
}

// Paystack holds the first payout until a person verifies the account in its dashboard (there is
// no API for that), so admins hear about every new or changed account. Last 4 digits only.
async function alertAdmins(account) {
  const changed = account.changes.length > 0;
  await require("./giftPayments").alertAdmins({ title: changed ? "Gift payout account changed" : "New gift payout account", reference: account.subaccountCode,
    reason: `${account.bankName}, account ending ${account.last4}${account.mode === "test" ? " (test mode)" : ""}. ${account.verified ? "Paystack shows it as verified." : "Paystack holds the first payout until someone verifies it in the Paystack dashboard, under Subaccounts."}`,
    link: "/super-admin/payments?view=payouts", dedupeKey: `payout-account:${account.subaccountCode}:${account.changes.length}`, where: "Payout accounts to verify" });
}

// Step 2: the couple confirms the name. Creates the Paystack subaccount the first time,
// and updates it (password required, owner emailed) every time after that.
async function save(userId, input) {
  requireEnabled();
  const values = accountInput(input, ["bankCode", "accountNumber", "confirmedName", "password"]);
  const user = await User.findById(userId).select("email password role displayName partner1Name partner2Name").lean();
  if (!user || user.role !== "user") throw fail(403, "Only a couple or organizer account can receive gifts.");
  const existing = await current(userId);
  if (existing) {
    if (typeof input.password !== "string" || !input.password || !(await bcrypt.compare(input.password, user.password))) {
      throw fail(400, "Enter your password to change where gifts are paid.", "PASSWORD_REQUIRED");
    }
  }
  const { bank, accountName } = await resolve(values);
  if (!sameName(input.confirmedName, accountName)) throw fail(409, "The account name changed. Check it and confirm again.", "ACCOUNT_NAME_CHANGED");
  const businessName = (user.displayName || [user.partner1Name, user.partner2Name].filter(Boolean).join(" & ") || "VowLink couple").slice(0, 100);
  const details = { bankCode: bank.code, bankName: bank.name, accountName, last4: values.accountNumber.slice(-4) };
  const client = paystack();
  if (existing) {
    const updated = await client.updateSubaccount(existing.subaccountCode, { businessName, bankCode: bank.code, accountNumber: values.accountNumber });
    Object.assign(existing, details, { verified: updated?.is_verified === true, verificationCheckedAt: new Date() });
    existing.markModified("verified"); // always written, so a check running at the same time cannot leave the old answer
    existing.changes.push({ at: new Date(), bankName: bank.name, last4: details.last4 });
    await existing.save();
    await Promise.all([notifyChange(user, existing), alertAdmins(existing)]);
    return view(existing);
  }
  const created = await client.createSubaccount({ businessName, bankCode: bank.code, accountNumber: values.accountNumber,
    percentageCharge: VOWLINK_FEE_PERCENT, description: `VowLink gifts for account ${userId}` });
  if (!/^ACCT_[A-Za-z0-9]+$/.test(created?.subaccount_code || "")) throw fail(502, "Paystack could not set up this payout account. Nothing was changed. Please retry later.");
  let account;
  try {
    account = await PayoutAccount.create({ userId, mode: client.mode(), subaccountCode: created.subaccount_code, ...details, verified: created.is_verified === true, verificationCheckedAt: new Date() });
  } catch (error) {
    // Two saves at once: keep the first, so gifts never go to an account the couple did not see.
    if (error.code === 11000) throw fail(409, "A payout account was just added in another tab. Reload to see it.", "PAYOUT_ACCOUNT_EXISTS");
    throw error;
  }
  await alertAdmins(account);
  return view(account);
}

// --- Accounts waiting for verification in the Paystack dashboard --------------------------
const unverified = () => ({ mode: paystack().mode(), verified: { $ne: true } });
const unverifiedCount = async () => (paystack().configured() ? PayoutAccount.countDocuments(unverified()) : 0);
async function toVerify() {
  if (!paystack().configured()) return { total: 0, accounts: [] };
  const [total, accounts] = await Promise.all([unverifiedCount(), PayoutAccount.find(unverified()).sort({ createdAt: 1 }).limit(100).lean()]);
  const ids = accounts.map((account) => account.userId);
  const [owners, events] = await Promise.all([
    User.find({ _id: { $in: ids } }).select("email displayName partner1Name partner2Name").lean(),
    require("../models/EventWorkspace").find({ ownerUserId: { $in: ids }, "gifts.online": true }).select("ownerUserId shared.title").lean(),
  ]);
  const ownerBy = new Map(owners.map((user) => [String(user._id), user]));
  return { total, accounts: accounts.map((account) => {
    const owner = ownerBy.get(String(account.userId)) || {}, change = account.changes?.at(-1);
    return { id: String(account._id), subaccountCode: account.subaccountCode, mode: account.mode, ownerUserId: String(account.userId), ownerEmail: owner.email || "",
      ownerName: owner.displayName || [owner.partner1Name, owner.partner2Name].filter(Boolean).join(" & "),
      events: events.filter((event) => String(event.ownerUserId) === String(account.userId)).map((event) => event.shared?.title).filter(Boolean),
      bankName: account.bankName, last4: account.last4, changed: Boolean(change), at: change?.at || account.createdAt, checkedAt: account.verificationCheckedAt || null };
  }) };
}
// Asks Paystack about the unverified accounts only, the longest unchecked first.
async function refreshVerification({ limit = 50 } = {}) {
  const result = { checked: 0, verified: 0, failed: 0 };
  if (!paystack().configured()) return result;
  for (const account of await PayoutAccount.find(unverified()).sort({ verificationCheckedAt: 1, createdAt: 1 }).limit(limit).lean()) {
    try {
      const verified = (await paystack().fetchSubaccount(account.subaccountCode))?.is_verified === true;
      // Skipped if the couple changed the account meanwhile: this answer was about the old one.
      const saved = await PayoutAccount.updateOne({ _id: account._id, changes: { $size: account.changes?.length || 0 } }, { $set: { verified, verificationCheckedAt: new Date() } });
      result.checked += 1;
      if (verified && saved.matchedCount) result.verified += 1;
    } catch (error) {
      result.failed += 1;
      if (error.code === "PAYSTACK_LIMIT_REACHED") break;
    }
  }
  return result;
}
let verificationTimer = null;
// Four times a day, so a couple's page catches up even if nobody presses Refresh. Reads only.
function startVerificationChecks() {
  if (!onlineGiftsEnabled() || verificationTimer) return false;
  const tick = () => refreshVerification().catch((error) => console.warn("[PAYOUT ACCOUNT] Verification check failed:", error.message));
  verificationTimer = setInterval(tick, 6 * 60 * 60 * 1000); verificationTimer.unref?.();
  return true;
}

module.exports = { toVerify, unverifiedCount, refreshVerification, startVerificationChecks, onlineGiftsEnabled, requireEnabled, banks, resetBankCache, check, save, overview, current };
