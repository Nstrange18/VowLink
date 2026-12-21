// Paystack can pass its processing fee to the customer. The charge then carries:
//   amount           what the customer paid (price + fee), in kobo
//   requested_amount the price VowLink asked for at checkout, in kobo
//   fees             Paystack's fee, in kobo
// When the business pays the fee, amount === requested_amount and the fee is
// deducted from settlement instead. This module separates a legitimate,
// fully explained customer-paid fee from a wrong payment.

// Sanity bound on a customer-paid fee: above Paystack's international card rate
// (3.9% + NGN 100) grossed up, so no real fee is refused, while any larger
// "fee" is treated as an unexplained amount.
const maxCustomerFeeKobo = (requestedKobo) => Math.ceil(requestedKobo * 0.045) + 15000;

const isKobo = (value) => Number.isSafeInteger(value) && value > 0;

// Returns { status, baseKobo, feeKobo, feePaidBy }.
//   status "ok"          the price portion is baseKobo
//   status "incomplete"  the amount is above the price and the fee details are
//                        missing (a webhook can arrive without them); confirm
//                        through Paystack's verify API before deciding
//   status "invalid"     the numbers cannot be explained; never activate
function splitCharge(transaction) {
  const amount = transaction?.amount;
  if (!isKobo(amount)) return { status: "invalid", reason: "Missing or invalid amount." };
  const requested = transaction.requested_amount;
  if (requested === undefined || requested === null) return { status: "incomplete", baseKobo: amount, feeKobo: 0, feePaidBy: "unknown" };
  if (!isKobo(requested)) return { status: "invalid", reason: "Invalid requested amount." };
  if (requested === amount) return { status: "ok", baseKobo: amount, feeKobo: 0, feePaidBy: "business" };
  if (requested > amount) return { status: "invalid", reason: "Paid less than the requested amount." };
  const surcharge = amount - requested;
  const fees = transaction.fees;
  if (!Number.isSafeInteger(fees) || fees !== surcharge) return { status: "invalid", reason: "Extra amount is not explained by Paystack's fee." };
  if (surcharge > maxCustomerFeeKobo(requested)) return { status: "invalid", reason: "Fee is larger than any Paystack fee." };
  return { status: "ok", baseKobo: requested, feeKobo: surcharge, feePaidBy: "customer" };
}

// Compares a charge against the server-set price. Returns "match", "mismatch" or "incomplete".
function matchPrice(transaction, expectedKobo) {
  const split = splitCharge(transaction);
  if (split.status === "invalid") return "mismatch";
  // Without fee details, only an exact charge can be trusted.
  if (split.status === "incomplete") return transaction.amount === expectedKobo ? "match" : transaction.amount > expectedKobo ? "incomplete" : "mismatch";
  return split.baseKobo === expectedKobo ? "match" : "mismatch";
}

module.exports = { splitCharge, matchPrice, maxCustomerFeeKobo };
