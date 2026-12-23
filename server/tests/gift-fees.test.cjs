const { giftQuote, quoteView, estimatePaystackFeeKobo, parseGiftNgn, MIN_GIFT_NGN, MAX_GIFT_NGN } = require("../utils/giftFees");

describe("online gift quote", () => {
  test("totals match what Paystack test checkout charged with fees passed to the customer", () => {
    // Measured in Paystack test mode on 21 December 2026.
    expect(estimatePaystackFeeKobo(1050000)).toBe(1076143 - 1050000); // asked 10,500 -> paid 10,761.43
    expect(estimatePaystackFeeKobo(1076142)).toBe(1102683 - 1076142); // asked 10,761.42 -> paid 11,026.83
    expect(estimatePaystackFeeKobo(105000)).toBe(106599 - 105000); // asked 1,050 -> 1,065.99 (NGN 100 waived)
    expect(estimatePaystackFeeKobo(500000)).toBe(517767 - 500000); // a plan payment, asked 5,000 -> 5,177.67
    expect(estimatePaystackFeeKobo(300000)).toBe(314721 - 300000);
  });
  test("NGN 10,000 gift: couple gets the full gift, VowLink 5%, guest pays 10,761.43", () => {
    const quote = giftQuote(10000);
    expect(quote).toMatchObject({ giftKobo: 1000000, vowlinkFeeKobo: 50000, requestKobo: 1050000, totalKobo: 1076143, feePercent: 5 });
    expect(quoteView(quote)).toMatchObject({ giftNgn: 10000, serviceFeeNgn: 761.43, totalNgn: 10761.43, coupleReceivesNgn: 10000 });
  });
  test("Paystack's fee is capped at NGN 2,000", () => {
    expect(giftQuote(200000)).toMatchObject({ requestKobo: 21000000, paystackFeeKobo: 200000, totalKobo: 21200000 });
  });
  test("every quote adds up and covers Paystack's fee on the whole total", () => {
    for (let gift = MIN_GIFT_NGN; gift <= 400000; gift += 997) {
      const q = giftQuote(gift);
      expect(q.giftKobo + q.vowlinkFeeKobo + q.paystackFeeKobo).toBe(q.totalKobo);
      expect(q.serviceFeeKobo).toBe(q.vowlinkFeeKobo + q.paystackFeeKobo);
      const flat = q.totalKobo >= 250000 ? 10000 : 0;
      expect(q.paystackFeeKobo).toBeGreaterThanOrEqual(Math.min(Math.round(q.totalKobo * 0.015) + flat, 200000) - 1);
    }
  });
  test.each([[999], [0], [-5], [1000.5], ["12a"], [null], [undefined], [MAX_GIFT_NGN + 1], [Number.MAX_SAFE_INTEGER + 2]])("%p is not a valid gift", (value) => {
    expect(() => parseGiftNgn(value)).toThrow(expect.objectContaining({ status: 400 }));
  });
  test("whole naira from a form field are accepted", () => {
    expect(parseGiftNgn("25000")).toBe(25000);
    expect(parseGiftNgn(MIN_GIFT_NGN)).toBe(MIN_GIFT_NGN);
  });
});
