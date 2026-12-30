const { classify } = require("../scripts/assess-legacy-plan-alignment.cjs");
const { decide } = require("../services/legacyPlanPayments");

test("an original wedding inside the per-event people limit fits the unified plan", () => {
  expect(classify({ tier: "plus", links: 60, people: 95, responded: 40, attendingPeople: 70 })).toMatchObject({ category: "fits_unified", fitsUnified: true, unifiedPeopleLimit: 100 });
});
test("an original Classic keeps its one link and 20 responses; more people than 20 would need the keep-what-you-have rule", () => {
  const row = classify({ tier: "free", links: 1, people: 30, responded: 1, attendingPeople: 30 });
  expect(row).toMatchObject({ category: "exceeds_unified", overBy: 10, nextPlanThatFits: "plus", original: { links: 1, rsvps: 20 } });
});
test("Plus counted in links can hold more people than Plus counted in people", () => {
  expect(classify({ tier: "plus", links: 100, people: 180, responded: 100, attendingPeople: 160 })).toMatchObject({ category: "exceeds_unified", overBy: 80, nextPlanThatFits: "pro" });
});
test("unpaid accounts are not assessed", () => {
  expect(classify({ tier: "unpaid", links: 0, people: 0 }).category).toBe("no_paid_plan");
});
test("payment decisions only move a plan upwards and flag anything unexpected for a person", () => {
  expect(decide({ current: "free", kind: "upgrade", fromTier: "free", tier: "pro" })).toEqual({ grant: "pro", status: "applied" });
  expect(decide({ current: "plus", kind: "upgrade", fromTier: "free", tier: "pro" })).toEqual({ grant: "pro", status: "needs_review", reason: "paid_from_lower_plan" });
  expect(decide({ current: "pro", kind: "upgrade", fromTier: "plus", tier: "pro" })).toMatchObject({ grant: null, reason: "already_held" });
  expect(decide({ current: "unpaid", kind: "upgrade", fromTier: "plus", tier: "pro" })).toMatchObject({ grant: null, reason: "base_plan_not_held" });
  expect(decide({ current: "unpaid", kind: "first", tier: "plus" })).toEqual({ grant: "plus", status: "applied" });
  expect(decide({ current: "pro", kind: "first", tier: "plus" })).toMatchObject({ grant: null, reason: "already_held" });
});
