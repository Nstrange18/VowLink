// Online cash gifts: what a guest pays, what the couple receives and what VowLink earns.
//
// VowLink asks Paystack for the gift plus VowLink's 5%. The Paystack account passes its
// processing fee to the customer ("Pass fees to customers"), so Paystack adds its own
// fee on top at checkout. This was measured in test mode on 21 December 2026: asking for
// NGN 10,500 (a NGN 10,000 gift + 5%) charged the guest NGN 10,761.43.
//
// The Paystack fee here is only the estimate the guest sees before checkout. What the
// guest really paid, and how Paystack split it, always comes from Paystack's verify API.
const VOWLINK_FEE_PERCENT = 5;
const MIN_GIFT_NGN = 1000;
const MAX_GIFT_NGN = 5_000_000;

// Paystack local rate passed to the customer: total = ceil((request + NGN 100) / 0.985),
// the NGN 100 waived when the total is under NGN 2,500, the fee capped at NGN 2,000.
// Matches the checkout totals Paystack showed in test mode (NGN 1,050 -> 1,065.99,
// NGN 10,500 -> 10,761.43, NGN 10,761.42 -> 11,026.83).
const ceilDiv985 = (kobo) => Math.floor((kobo * 1000 + 984) / 985);
function estimatePaystackFeeKobo(requestKobo) {
  let total = ceilDiv985(requestKobo);
  if (total >= 250000) total = ceilDiv985(requestKobo + 10000);
  return Math.min(total - requestKobo, 200000);
}

const fail = (message) => Object.assign(new Error(message), { status: 400, code: "GIFT_AMOUNT_INVALID" });
function parseGiftNgn(value) {
  const amount = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value;
  if (!Number.isSafeInteger(amount)) throw fail(`Enter a whole amount in naira, from ₦${MIN_GIFT_NGN.toLocaleString("en-NG")}.`);
  if (amount < MIN_GIFT_NGN) throw fail(`The smallest gift is ₦${MIN_GIFT_NGN.toLocaleString("en-NG")}.`);
  if (amount > MAX_GIFT_NGN) throw fail(`The largest online gift is ₦${MAX_GIFT_NGN.toLocaleString("en-NG")}.`);
  return amount;
}

// Every amount in kobo. requestKobo is what VowLink asks Paystack for; the couple's share
// of it is exactly giftKobo, and VowLink's flat transaction charge is vowlinkFeeKobo.
function giftQuote(value) {
  const giftNgn = parseGiftNgn(value);
  const giftKobo = giftNgn * 100;
  const vowlinkFeeKobo = giftNgn * VOWLINK_FEE_PERCENT; // 5% of the gift, in kobo
  const requestKobo = giftKobo + vowlinkFeeKobo;
  const paystackFeeKobo = estimatePaystackFeeKobo(requestKobo);
  return { giftKobo, vowlinkFeeKobo, requestKobo, paystackFeeKobo, serviceFeeKobo: vowlinkFeeKobo + paystackFeeKobo,
    totalKobo: requestKobo + paystackFeeKobo, feePercent: VOWLINK_FEE_PERCENT };
}
// The same quote in naira, for screens.
const quoteView = (quote) => ({ giftNgn: quote.giftKobo / 100, serviceFeeNgn: quote.serviceFeeKobo / 100, totalNgn: quote.totalKobo / 100,
  vowlinkFeeNgn: quote.vowlinkFeeKobo / 100, paystackFeeNgn: quote.paystackFeeKobo / 100, coupleReceivesNgn: quote.giftKobo / 100 });

module.exports = { VOWLINK_FEE_PERCENT, MIN_GIFT_NGN, MAX_GIFT_NGN, estimatePaystackFeeKobo, parseGiftNgn, giftQuote, quoteView };
