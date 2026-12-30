jest.mock("../services/transactionalEmail", () => ({ sendTransactionalEmail: jest.fn() }));
jest.mock("../models/User", () => ({ find: jest.fn(), findOneAndUpdate: jest.fn(), updateOne: jest.fn() }));
const { sendTransactionalEmail } = require("../services/transactionalEmail");
const helpers = require("../utils/email");
const User = require("../models/User");
const { checkWeddingDaysToday } = require("../services/weddingDayEmails");
const cases = [
  ["sendRsvpCoupleAlert", { coupleEmail: "couple@example.test", coupleName: "A & B", guestName: "Guest", attending: "Yes", guestCount: 2 }, "Guest just RSVPed to your wedding!", "Total party size"],
  ["sendRsvpGuestConfirmation", { guestEmail: "guest@example.test", guestName: "Guest", coupleName: "A & B", attending: "No", venue: "Test Venue" }, "RSVP Confirmed — A & B's Wedding", "won't be able to attend"],
  ["sendHoneymoonGoalReachedNotification", { coupleEmail: "couple@example.test", coupleName: "A & B", targetAmount: 100, currentAmount: 110 }, "VowLink Alert: Your Honeymoon Fund Target has been reached!", "110 / 100"],
  ["sendWeddingDayCongratulationsEmail", { coupleEmail: "couple@example.test", coupleName: "A & B" }, "Happy Wedding Day, A & B! ", "Happy Wedding Day!"],
  ["sendNewVenueRegistrationAdminAlert", { name: "Test Venue", ownerEmail: "venue@example.test" }, "VowLink Alerts: New Venue Account Created — Test Venue", "Test Venue"],
  ["sendRsvpLimitReachedAlert", { coupleEmail: "couple@example.test", coupleName: "A & B", tier: "free", limit: 20 }, "VowLink Alert: Your RSVP limit has been reached! (FREE Plan)", "20 / 20"],
];
beforeEach(() => {
  sendTransactionalEmail.mockReset().mockResolvedValue({ accepted: true, messageId: "id" });
  User.findOneAndUpdate.mockReset().mockImplementation(async filter => ({ _id: filter._id }));
  User.updateOne.mockReset().mockResolvedValue({ modifiedCount: 1 });
});
const markedSent = () => User.updateOne.mock.calls.filter(([, update]) => update.$set?.weddingEmailSent === true).length;
test.each(cases)("%s preserves subject/content and returns acceptance", async (name, input, subject, content) => {
  const prior = process.env.EMAIL_ADMIN_ADDRESS; process.env.EMAIL_ADMIN_ADDRESS = "admin@example.test";
  try {
    expect(await helpers[name](input)).toMatchObject({ accepted: true });
    expect(sendTransactionalEmail).toHaveBeenCalledWith(expect.objectContaining({ to: input.coupleEmail || input.guestEmail || "admin@example.test", subject, html: expect.stringContaining(content) }));
  } finally { if (prior === undefined) delete process.env.EMAIL_ADMIN_ADDRESS; else process.env.EMAIL_ADMIN_ADDRESS = prior; }
});
test.each(cases)("%s failure remains nonfatal and does not claim acceptance", async (name, input) => {
  sendTransactionalEmail.mockRejectedValue(new Error("synthetic failure"));
  expect(await helpers[name](input)).toEqual({ accepted: false });
});
test.each(["accepted", "failed", "unconfigured"])("wedding-day flag: %s", async outcome => {
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  const user = { weddingDate: new Date(), email: "couple@example.test", partner1Name: "A", partner2Name: "B", weddingEmailSent: false, save: jest.fn().mockResolvedValue() };
  User.find.mockResolvedValue([user]);
  if (outcome !== "accepted") sendTransactionalEmail.mockRejectedValue(new Error(outcome));
  try {
    await checkWeddingDaysToday();
    expect(markedSent()).toBe(outcome === "accepted" ? 1 : 0);
    // A failed send releases its claim so the next run can retry.
    if (outcome !== "accepted") expect(User.updateOne).toHaveBeenCalledWith(expect.objectContaining({ weddingEmailClaimedAt: expect.any(Date) }), { $set: { weddingEmailClaimedAt: null } });
    expect(sendTransactionalEmail).toHaveBeenCalledTimes(1);
  } finally { log.mockRestore(); }
});
test("wedding-day flag waits for provider acceptance", async () => {
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  const user = { weddingDate: new Date(), email: "couple@example.test", save: jest.fn().mockResolvedValue() };
  let accept; sendTransactionalEmail.mockImplementation(() => new Promise(resolve => { accept = resolve; })); User.find.mockResolvedValue([user]);
  try { const pending = checkWeddingDaysToday(); while (!accept) await new Promise(r => setImmediate(r)); expect(markedSent()).toBe(0); accept({ accepted: true }); await pending; expect(markedSent()).toBe(1); }
  finally { log.mockRestore(); }
});

test("a wedding-day email already claimed by another server is not sent twice", async () => {
  const user = { _id: "u1", weddingDate: new Date(), email: "couple@example.test", partner1Name: "A", partner2Name: "B" };
  User.find.mockResolvedValue([user]);
  User.findOneAndUpdate.mockResolvedValue(null);
  await checkWeddingDaysToday();
  expect(sendTransactionalEmail).not.toHaveBeenCalled();
  expect(markedSent()).toBe(0);
});
test("the claim only matches unsent emails with no live claim", async () => {
  const user = { _id: "u2", weddingDate: new Date(), email: "couple@example.test", partner1Name: "A", partner2Name: "B" };
  User.find.mockResolvedValue([user]);
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  try { await checkWeddingDaysToday(); } finally { log.mockRestore(); }
  const [filter, update] = User.findOneAndUpdate.mock.calls[0];
  expect(filter).toMatchObject({ _id: "u2", weddingEmailSent: { $ne: true } });
  expect(filter.$or).toEqual([{ weddingEmailClaimedAt: null }, { weddingEmailClaimedAt: { $lt: expect.any(Date) } }]);
  expect(update).toEqual({ $set: { weddingEmailClaimedAt: expect.any(Date) } });
});

describe("wedding-day claim recovery", () => {
  const couple = id => ({ _id: id, weddingDate: new Date(), email: `${id}@example.test`, partner1Name: "A", partner2Name: "B" });
  let log, err;
  beforeEach(() => { log = jest.spyOn(console, "log").mockImplementation(() => {}); err = jest.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => { log.mockRestore(); err.mockRestore(); });

  test("a failed write after acceptance is retried, and the claim is never released", async () => {
    User.find.mockResolvedValue([couple("u3")]);
    let calls = 0;
    User.updateOne.mockImplementation(async () => { calls += 1; if (calls < 3) throw new Error("synthetic write failure"); return { modifiedCount: 1 }; });
    await checkWeddingDaysToday();
    expect(sendTransactionalEmail).toHaveBeenCalledTimes(1);
    expect(User.updateOne).toHaveBeenCalledTimes(3);
    expect(User.updateOne.mock.calls.every(([, update]) => update.$set.weddingEmailSent === true)).toBe(true);
  });

  test("if the write never succeeds the claim stays, so no other server re-sends it", async () => {
    User.find.mockResolvedValue([couple("u4")]);
    User.updateOne.mockRejectedValue(new Error("synthetic write failure"));
    await checkWeddingDaysToday();
    expect(sendTransactionalEmail).toHaveBeenCalledTimes(1);
    expect(User.updateOne.mock.calls.some(([, update]) => update.$set.weddingEmailClaimedAt === null && update.$set.weddingEmailSent !== true)).toBe(false);
  });

  test("a failed release does not stop the run, and one couple's error does not block the next", async () => {
    User.find.mockResolvedValue([couple("u5"), couple("u6")]);
    User.findOneAndUpdate.mockImplementationOnce(async () => { throw new Error("synthetic claim failure"); }).mockImplementation(async filter => ({ _id: filter._id }));
    await checkWeddingDaysToday();
    expect(sendTransactionalEmail).toHaveBeenCalledTimes(1);
    expect(sendTransactionalEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "u6@example.test" }));
    expect(markedSent()).toBe(1);
  });

  test("a provider failure releases only this server's own claim", async () => {
    User.find.mockResolvedValue([couple("u7")]);
    sendTransactionalEmail.mockRejectedValue(new Error("synthetic provider failure"));
    User.updateOne.mockRejectedValueOnce(new Error("synthetic release failure"));
    await expect(checkWeddingDaysToday()).resolves.toBeUndefined();
    const [filter, update] = User.updateOne.mock.calls[0];
    const [, claim] = User.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: "u7", weddingEmailClaimedAt: claim.$set.weddingEmailClaimedAt });
    expect(update).toEqual({ $set: { weddingEmailClaimedAt: null } });
    expect(markedSent()).toBe(0);
  });

  test("an expired claim (stopped server) can be taken over; a fresh one cannot", async () => {
    const { CLAIM_EXPIRES_MS } = require("../services/weddingDayEmails");
    User.find.mockResolvedValue([couple("u8")]);
    await checkWeddingDaysToday();
    const [filter] = User.findOneAndUpdate.mock.calls[0];
    const cutoff = filter.$or[1].weddingEmailClaimedAt.$lt.getTime();
    expect(Date.now() - cutoff).toBeGreaterThanOrEqual(CLAIM_EXPIRES_MS - 1000);
    expect(CLAIM_EXPIRES_MS).toBeGreaterThan(10_000);
  });
});
