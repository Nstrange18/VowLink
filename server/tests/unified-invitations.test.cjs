// One VowLink invitation experience (19 Dec 2026): original wedding designs for every event,
// library designs for the original wedding dashboard, and unified plan limits (D3).
jest.mock("../models/User", () => ({ findById: jest.fn(), findOneAndUpdate: jest.fn() }));
jest.mock("../services/mediaStorage", () => {
  const storage = { upload: jest.fn(), destroy: jest.fn().mockResolvedValue() };
  return { mediaStorage: () => storage, parseImageUpload: (value) => ({ dataUri: value }), prepareImage: async (value) => ({ dataUri: value }), storage };
});
const User = require("../models/User");
const { storage } = require("../services/mediaStorage");
const limits = require("../utils/legacyPlanLimits");
const { originalTier, ORIGINAL_DESIGNS } = require("../utils/originalInvitationDesigns");
const { INVITATION_TEMPLATES, LIBRARY_TEMPLATES } = require("../utils/eventInvitationContracts");
const design = require("../services/legacyInviteDesign");

describe("original designs in the shared registry", () => {
  test("every original design is a valid event template with the plan it needs", () => {
    expect(ORIGINAL_DESIGNS).toHaveLength(48);
    for (const id of ORIGINAL_DESIGNS) expect(INVITATION_TEMPLATES).toContain(id);
    expect(LIBRARY_TEMPLATES).toHaveLength(41); // 40 designs and "Your own artwork"
    expect(originalTier("original-classic-floral")).toBe("free");
    expect(originalTier("original-burgundy-velvet-filigree")).toBe("pro");
    expect(originalTier("aurora")).toBeNull();
  });
});

describe("unified plan limits for the original wedding dashboard (D3)", () => {
  const links = (n, size = 1) => Array.from({ length: n }, () => ({ allowedGuests: size }));
  test("no launch date means every account keeps the original rule", () => {
    expect(limits.unifiedLimitsFrom({})).toBeNull();
    expect(limits.modelForFirstPurchase(new Date(), {})).toBeUndefined();
  });
  test("only a first plan bought on or after the launch date counts people", () => {
    const env = { UNIFIED_PLAN_LIMITS_FROM: "2027-01-01T00:00:00Z" };
    expect(limits.modelForFirstPurchase("2026-12-31T23:59:59Z", env)).toBeUndefined();
    expect(limits.modelForFirstPurchase("2027-01-01T00:00:00Z", env)).toBe("people");
  });
  test("grandfathered plans keep whichever is bigger: their link limit or the people limit", () => {
    const classic = { tier: "free" };
    // The original allowance: one link, whatever its party size.
    expect(limits.checkNewInvitations(classic, [], links(1, 8))).toBeNull();
    // Or the people limit across several links (20 for Classic).
    expect(limits.checkNewInvitations(classic, links(1), links(1))).toBeNull();
    expect(limits.checkNewInvitations(classic, links(9, 2), links(1, 2))).toBeNull();
    expect(limits.checkNewInvitations(classic, links(10, 2), links(1, 1))).toMatch(/1 invitation link, or up to 20 guests/);
    // A large party on the one original link still works, as before.
    expect(limits.checkNewInvitations(classic, [], links(1, 30))).toBeNull();
    expect(limits.checkNewInvitations({ tier: "plus" }, links(99, 10), links(1, 10))).toBeNull();
    expect(limits.checkNewInvitations({ tier: "plus" }, links(99), links(2))).toMatch(/exceed your Plus plan limit of 100/);
    expect(limits.checkPartyChange(classic, links(1), "x", 10)).toBeNull();
    expect(limits.rsvpLimit(classic)).toBe(20);
  });
  test("people-counted plans allow many links up to the people limit, including plus-ones", () => {
    const classic = { tier: "free", planLimitModel: "people" };
    expect(limits.checkNewInvitations(classic, links(9, 2), links(1, 2))).toBeNull();
    expect(limits.checkNewInvitations(classic, links(10, 2), links(1, 1))).toMatch(/Classic plan includes 20 guests .* invited 20; this would add 1/);
    expect(limits.checkNewInvitations({ ...classic, plusOnePolicy: "plus_one_allowed" }, links(9), links(2))).toMatch(/invited 18; this would add 4/);
    expect(limits.checkPartyChange(classic, [{ _id: "a", allowedGuests: 2 }, { _id: "b", allowedGuests: 10 }], "a", 11)).toMatch(/includes 20 guests/);
    expect(limits.checkPartyChange(classic, [{ _id: "a", allowedGuests: 2 }, { _id: "b", allowedGuests: 10 }], "a", 8)).toBeNull();
    expect(limits.rsvpLimit(classic)).toBeNull();
    expect(limits.checkNewInvitations({ tier: "unpaid", planLimitModel: "people" }, [], links(1))).toMatch(/Choose a plan/);
  });
});

describe("library designs on the original wedding dashboard", () => {
  const account = (extra = {}) => {
    const user = { _id: "u1", tier: "plus", inviteDesign: undefined, save: jest.fn().mockResolvedValue(), ...extra };
    User.findById.mockResolvedValue(user);
    return user;
  };
  const doc = (value) => value && { ...value, toObject: () => ({ ...value, photo: value.photo && { ...value.photo, toObject: undefined } }), photo: value.photo && { ...value.photo, toObject: () => value.photo } };
  beforeEach(() => jest.clearAllMocks());

  test("an account with no choice keeps its original card", async () => {
    account();
    expect(await design.getDesign("u1")).toEqual({ design: null });
  });
  test("saving a library design is validated and never exposes the storage key", async () => {
    const user = account();
    const saved = await design.saveDesign("u1", { design: { template: "aurora", accent: "#1f3a5f", font: "signature", tone: "dark", opening: "digital" } });
    expect(user.save).toHaveBeenCalled();
    expect(saved.design).toMatchObject({ template: "aurora", opening: "digital" });
    // Original designs are in the one picker too (19 December 2026); unknown ids are still refused.
    await expect(design.saveDesign("u1", { design: { template: "original-stardust", accent: "#1f3a5f" } })).resolves.toMatchObject({ design: { template: "original-stardust" } });
    await expect(design.saveDesign("u1", { design: { template: "not-a-design", accent: "#1f3a5f" } })).rejects.toMatchObject({ status: 400 });
    await expect(design.saveDesign("u1", { design: { template: "aurora", accent: "red" } })).rejects.toMatchObject({ status: 400 });
    await expect(design.saveDesign("u1", { design: { template: "artwork", accent: "#1f3a5f" } })).rejects.toMatchObject({ status: 400, message: /Upload your artwork/ });
    await expect(design.saveDesign("u1", { design: { template: "aurora", accent: "#1f3a5f" }, tier: "pro" })).rejects.toMatchObject({ status: 400 });
    expect(design.publicDesign({ template: "aurora", accent: "#000000", photo: { url: "https://x/y.webp", storageId: "secret" } })).toEqual({ template: "aurora", accent: "#000000", photo: { url: "https://x/y.webp" } });
  });
  test("returning to the original card clears the choice, keeping an uploaded picture for later", async () => {
    const user = account({ inviteDesign: doc({ template: "aurora", accent: "#1f3a5f", photo: { url: "https://x/a.webp", storageId: "s1", updatedAt: new Date() } }) });
    const result = await design.saveDesign("u1", { design: null });
    expect(user.inviteDesign.template).toBe("__original__");
    expect(result.design.template).toBeNull();
    const plain = account({ inviteDesign: doc({ template: "aurora", accent: "#1f3a5f" }) });
    await design.saveDesign("u1", { design: null });
    expect(plain.inviteDesign).toBeUndefined();
  });
  test("events-only accounts cannot use the original dashboard route", async () => {
    account({ accountMode: "events" });
    await expect(design.getDesign("u1")).rejects.toMatchObject({ status: 404 });
  });
  test("uploading artwork replaces the previous file only after the new one is stored", async () => {
    account({ inviteDesign: doc({ template: "aurora", accent: "#1f3a5f", photo: { url: "https://x/a.webp", storageId: "old", updatedAt: new Date() } }) });
    storage.upload.mockResolvedValue({ url: "https://x/b.webp", storageId: "new" });
    User.findOneAndUpdate.mockResolvedValue({ inviteDesign: { template: "aurora", accent: "#1f3a5f", photo: { url: "https://x/b.webp", storageId: "new" } } });
    const result = await design.setPhoto("u1", { image: "data:image/png;base64,AAAA" });
    expect(User.findOneAndUpdate.mock.calls[0][0]).toMatchObject({ "inviteDesign.photo.storageId": "old" });
    expect(storage.destroy).toHaveBeenCalledWith("old");
    expect(result.photo).toEqual({ url: "https://x/b.webp" });
    User.findOneAndUpdate.mockResolvedValue(null);
    await expect(design.setPhoto("u1", { image: "data:image/png;base64,AAAA" })).rejects.toMatchObject({ status: 409 });
    expect(storage.destroy).toHaveBeenLastCalledWith("new");
  });
});

describe("import review capacity and plus-ones (20 Dec 2026)", () => {
  const links = (n, size = 1) => Array.from({ length: n }, () => ({ allowedGuests: size }));
  test("people-counted plans report current, new, total, remaining and the amount over", () => {
    const cap = limits.capacitySummary({ tier: "free", planLimitModel: "people" }, links(4, 2), links(7, 2));
    expect(cap).toMatchObject({ unit: "people", current: 8, adding: 14, total: 22, limit: 20, remaining: 12, over: 2, fits: false });
  });
  test("original-rule plans are measured in whichever allowance is bigger", () => {
    expect(limits.capacitySummary({ tier: "plus" }, links(60, 3), links(40, 3))).toMatchObject({ unit: "links", total: 100, fits: true });
    expect(limits.capacitySummary({ tier: "free" }, links(3, 2), links(2, 2))).toMatchObject({ unit: "people", total: 10, fits: true });
    expect(limits.capacitySummary({ tier: "free" }, [], links(1, 30))).toMatchObject({ unit: "links", total: 1, fits: true });
  });
  test("plus-ones cannot be switched on past the plan", () => {
    expect(limits.checkPlusOneChange({ tier: "free", planLimitModel: "people" }, links(10, 2), "plus_one_allowed")).toMatch(/30 guests/);
    expect(limits.checkPlusOneChange({ tier: "free", planLimitModel: "people" }, links(5, 2), "plus_one_allowed")).toBeNull();
    expect(limits.checkPlusOneChange({ tier: "free", planLimitModel: "people" }, links(10, 2), "invitation_only")).toBeNull();
    // Original rule (D3): one link of any size stays allowed.
    expect(limits.checkPlusOneChange({ tier: "free" }, links(1, 25), "plus_one_allowed")).toBeNull();
  });
});
