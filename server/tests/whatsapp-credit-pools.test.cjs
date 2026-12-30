// Complimentary sends (original wedding Pro plan) versus purchased credits (account-wide).
jest.mock("../models/User", () => ({ findById: jest.fn(), findByIdAndUpdate: jest.fn(), findOneAndUpdate: jest.fn() }));
const User = require("../models/User");
const { getWhatsAppWallet, getWhatsAppUsage, getEventWhatsAppUsage, reserveEventWhatsAppCredits, releaseEventWhatsAppCredits } = require("../utils/whatsappCredits");

beforeEach(() => jest.clearAllMocks());
const legacyPro = (over = {}) => ({ tier: "pro", whatsappCloudIncludedSends: 100, whatsappCloudExtraSends: 0, whatsappCloudSendsUsed: 0, whatsappEventSendsUsed: 0, ...over });

test("a legacy Pro's 100 complimentary sends belong to the original wedding, not to events", () => {
  const user = legacyPro();
  expect(getWhatsAppUsage(user).remaining).toBe(100);
  expect(getEventWhatsAppUsage(user)).toMatchObject({ included: 0, remaining: 0, weddingComplimentaryRemaining: 100 });
});
test("purchased credits are account-wide: the wedding and events share one balance", () => {
  const user = legacyPro({ whatsappCloudExtraSends: 250 });
  expect(getEventWhatsAppUsage(user).remaining).toBe(250);
  expect(getWhatsAppUsage(user).remaining).toBe(350);
  // The wedding spends complimentary first, then purchased.
  const spent = legacyPro({ whatsappCloudExtraSends: 250, whatsappCloudSendsUsed: 130, whatsappEventSendsUsed: 20 });
  expect(getWhatsAppWallet(spent)).toMatchObject({ complimentaryRemaining: 0, purchasedUsed: 50, purchasedRemaining: 200 });
  expect(getWhatsAppUsage(spent).remaining).toBe(200);
  expect(getEventWhatsAppUsage(spent).remaining).toBe(200);
});
test("event sends never reduce the wedding's complimentary sends", () => {
  const user = legacyPro({ whatsappCloudExtraSends: 100, whatsappCloudSendsUsed: 10, whatsappEventSendsUsed: 100 });
  expect(getWhatsAppWallet(user)).toMatchObject({ complimentaryRemaining: 90, purchasedRemaining: 0 });
  expect(getWhatsAppUsage(user).remaining).toBe(90);
  expect(getEventWhatsAppUsage(user).remaining).toBe(0);
});
test("historical event sends recorded on the wedding counter stay consumed, nothing is refunded or charged again", () => {
  // Before the split, a legacy Pro's 30 event sends were taken from the wedding counter.
  const user = legacyPro({ whatsappCloudExtraSends: 100, whatsappCloudSendsUsed: 30 });
  expect(getWhatsAppWallet(user)).toMatchObject({ complimentaryRemaining: 70, purchasedRemaining: 100 });
});
test("accounts without the original Pro plan have no complimentary sends, whatever the schema default says", () => {
  const events = { tier: "unpaid", whatsappCloudIncludedSends: 100, whatsappCloudExtraSends: 100, whatsappCloudSendsUsed: 40, whatsappEventSendsUsed: 10 };
  expect(getWhatsAppWallet(events)).toMatchObject({ complimentary: 0, purchasedUsed: 50, purchasedRemaining: 50 });
  expect(getEventWhatsAppUsage(events).remaining).toBe(50);
});
test("event reservations draw only on purchased credits, in one bounded update", async () => {
  User.findOneAndUpdate.mockReturnValue({ select: async () => legacyPro({ whatsappCloudExtraSends: 10, whatsappEventSendsUsed: 3 }) });
  const result = await reserveEventWhatsAppCredits("u1", 3);
  expect(result).toMatchObject({ reserved: true, pool: "purchased", usage: { remaining: 7 } });
  const [filter, update] = User.findOneAndUpdate.mock.calls[0];
  expect(update).toEqual({ $inc: { whatsappEventSendsUsed: 3 } });
  expect(JSON.stringify(filter.$expr)).toContain("$whatsappCloudExtraSends");
  expect(JSON.stringify(filter.$expr)).not.toMatch(/\$add":\[\{"\$cond.*whatsappCloudIncludedSends.*whatsappCloudExtraSends/);
});
test("releases go back to the counter the credits came from", async () => {
  User.findOneAndUpdate.mockReturnValue({ select: async () => legacyPro() });
  await releaseEventWhatsAppCredits("u1", 2, undefined, "purchased");
  expect(User.findOneAndUpdate.mock.calls[0][1]).toEqual({ $inc: { whatsappEventSendsUsed: -2 } });
  await releaseEventWhatsAppCredits("u1", 1, undefined, undefined);
  expect(User.findOneAndUpdate.mock.calls[1][1]).toEqual({ $inc: { whatsappCloudSendsUsed: -1 } });
});
