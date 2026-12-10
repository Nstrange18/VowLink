// Pure policy rules: upgrade pricing, refund eligibility and legacy credit assessment.
const { upgradePriceNgn, upgradeOptions, PLAN_PRICES_NGN } = require("../utils/eventPlans");
const { refundEligibility, REFUND_WINDOW_MS } = require("../services/eventPaymentReviews");
const { classify } = require("../scripts/assess-legacy-event-credits.cjs");

describe("event plan upgrades", () => {
  test("cost the difference between current prices", () => {
    expect(PLAN_PRICES_NGN).toEqual({ free: 1500, plus: 2000, pro: 5000 });
    expect(upgradePriceNgn("free", "plus")).toBe(500);
    expect(upgradePriceNgn("free", "pro")).toBe(3500);
    expect(upgradePriceNgn("plus", "pro")).toBe(3000);
  });
  test("never allow the same tier, a downgrade or an unknown tier", () => {
    for (const [from, to] of [["plus", "plus"], ["pro", "plus"], ["plus", "free"], ["pro", "free"], ["gold", "pro"], ["free", "gold"], [undefined, "pro"]]) {
      expect(upgradePriceNgn(from, to)).toBeNull();
    }
    expect(upgradeOptions("pro")).toEqual([]);
    expect(upgradeOptions("plus").map((o) => [o.tier, o.amountKobo])).toEqual([["pro", 300000]]);
  });
});

describe("refund eligibility (advisory)", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  const paid = (days, extra = {}) => ({ status: "success", paidAt: new Date(now.getTime() - days * 86400000), ...extra });
  test("within 7 days and never published", () => {
    expect(refundEligibility(paid(0), {}, now).basis).toBe("within_7_days_unpublished");
    expect(refundEligibility({ status: "success", paidAt: new Date(now.getTime() - REFUND_WINDOW_MS) }, {}, now).eligible).toBe(true);
  });
  test("outside the window or after publishing needs a person", () => {
    expect(refundEligibility(paid(8), {}, now)).toMatchObject({ eligible: false, basis: "outside_window" });
    expect(refundEligibility(paid(1), { firstPublishedAt: new Date() }, now)).toMatchObject({ eligible: false, basis: "published" });
    expect(refundEligibility({ status: "success" }, {}, now).basis).toBe("outside_window");
  });
  test("duplicate charges and paid-but-not-applied payments are refundable", () => {
    expect(refundEligibility({ status: "duplicate" }, { firstPublishedAt: new Date() }, now).basis).toBe("duplicate_charge");
    expect(refundEligibility({ status: "rejected", providerStatus: "success" }, {}, now).basis).toBe("paid_not_applied");
    expect(refundEligibility({ status: "failed" }, {}, now).eligible).toBe(false);
  });
});

describe("legacy event credit assessment", () => {
  const base = { weddingDate: null, eventPlans: 0 };
  test("only verified paid accounts become candidates, mapped tier for tier", () => {
    expect(classify({ ...base, accountTier: "plus", paidTiers: ["plus"] })).toMatchObject({ candidate: true, category: "eligible_candidate", proposedEventTier: "plus" });
    expect(classify({ ...base, accountTier: "free", paidTiers: ["free"] })).toMatchObject({ proposedEventPlan: "Classic" });
  });
  test("no payment evidence, a mismatch or an existing event plan is never a straight candidate", () => {
    expect(classify({ ...base, accountTier: "pro", paidTiers: [] })).toMatchObject({ candidate: false, category: "tier_without_payment_evidence" });
    expect(classify({ ...base, accountTier: "pro", paidTiers: ["plus"] })).toMatchObject({ candidate: false, category: "tier_above_paid" });
    expect(classify({ ...base, accountTier: "plus", paidTiers: ["plus"], eventPlans: 1 })).toMatchObject({ candidate: false, category: "already_has_event_plan" });
    expect(classify({ ...base, accountTier: "unpaid", paidTiers: ["plus"] })).toMatchObject({ candidate: false, category: "not_paid_tier" });
    expect(classify({ ...base, accountTier: "plus", paidTiers: ["pro"] })).toMatchObject({ category: "paid_above_account_tier" });
  });
  test("reports whether the wedding date has passed without deciding on it", () => {
    const now = new Date("2026-12-08");
    expect(classify({ ...base, accountTier: "plus", paidTiers: ["plus"], weddingDate: "2026-01-01", now }).weddingDatePassed).toBe(true);
    expect(classify({ ...base, accountTier: "plus", paidTiers: ["plus"], weddingDate: "2027-06-01", now }).weddingDatePassed).toBe(false);
  });
});
