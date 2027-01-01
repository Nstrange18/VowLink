// The guest's gift breakdown before checkout, the same calculation as server/utils/giftFees.js.
// Only an estimate for the screen: the server sets the amounts, and Paystack checkout shows
// the final total (it adds its own fee to the gift + VowLink's 5%).
export const MIN_GIFT_NGN = 1000
export const MAX_GIFT_NGN = 5_000_000
export const VOWLINK_FEE_PERCENT = 5

const ceilDiv985 = kobo => Math.floor((kobo * 1000 + 984) / 985)
export function estimatePaystackFeeKobo(requestKobo) {
  let total = ceilDiv985(requestKobo)
  if (total >= 250000) total = ceilDiv985(requestKobo + 10000)
  return Math.min(total - requestKobo, 200000)
}

// Returns null for anything that is not a whole naira amount within the limits.
export function giftBreakdown(value, { min = MIN_GIFT_NGN, max = MAX_GIFT_NGN, feePercent = VOWLINK_FEE_PERCENT } = {}) {
  const giftNgn = typeof value === 'number' ? value : /^\d+$/.test(String(value ?? '').trim()) ? Number(String(value).trim()) : NaN
  if (!Number.isSafeInteger(giftNgn) || giftNgn < min || giftNgn > max) return null
  const giftKobo = giftNgn * 100
  const vowlinkFeeKobo = giftNgn * feePercent
  const paystackFeeKobo = estimatePaystackFeeKobo(giftKobo + vowlinkFeeKobo)
  const serviceFeeKobo = vowlinkFeeKobo + paystackFeeKobo
  return { giftNgn, serviceFeeNgn: serviceFeeKobo / 100, totalNgn: (giftKobo + serviceFeeKobo) / 100 }
}

export const formatNaira = (value, { decimals } = {}) => {
  const fraction = decimals ?? (Number.isInteger(value) ? 0 : 2)
  return `₦${Number(value).toLocaleString('en-NG', { minimumFractionDigits: fraction, maximumFractionDigits: fraction })}`
}
