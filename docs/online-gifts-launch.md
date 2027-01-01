# Online gifts: launch and daily checks

Each couple has one Paystack subaccount. Paystack pays the couple the full gift, and VowLink keeps 5% on top.

## Before turning it on

- [ ] Paystack confirms that creating subaccounts through the API works in live mode for VowLink.
- [ ] Real webhook delivery passes on staging. See [staging-webhook-runbook.md](staging-webhook-runbook.md).
- [ ] `EMAIL_ADMIN_ADDRESS` is set, so held gifts and new payout accounts reach someone by email as well as in the app.
- [ ] At least one person has a Paystack role that allows managing subaccounts.
- [ ] Decide on `GIFT_CLEANUP_ENABLED`. It is off by default, and deletes gift attempts still unpaid after 30 days.
- [ ] Set `ONLINE_GIFTS_ENABLED=true`.

## Every day: verify payout accounts

Paystack holds the first payout to a **new or changed** subaccount until a person verifies it ([Paystack's article](https://support.paystack.com/en/articles/2125314)). There is no API for this, so a missed account means a couple is not paid.

1. Open Super Admin, Payments, **Payout accounts**. Admins are also alerted when a couple adds or changes an account.
2. In the Paystack dashboard, open **Subaccounts** and select the account with the same code. Check the bank and last 4 digits.
3. Choose **Verify Subaccounts**.
4. Back in Super Admin, press **Refresh from Paystack**. The account leaves the list, and the couple's panel stops saying that Paystack is checking it.

After that, naira payouts normally arrive the next working day. VowLink also re-checks unverified accounts every 6 hours.

## Held gifts

Super Admin, Payments, **Held gifts** lists payments that did not pass VowLink's checks. Approve adds the gift to the couple's total, after checking with Paystack again. Close keeps it out and cannot be undone in the app. Neither moves money.

## Refunds

Gifts are refunded only when the payment itself went wrong, for example a double charge or a wrong amount.

- Issue the refund in the Paystack dashboard. VowLink never sends one.
- VowLink takes the refunded amount off the couple's total when Paystack reports it.
- Paystack takes the money from VowLink's balance first. If that is short, it may take the rest from the couple's payouts.

## Gift notes
While online gifts are on, the note to guests (event gift note and wedding registry note) may not contain a 10-digit account number. Saving such a note, or turning online gifts on while the saved note has one, is refused with a message telling the couple to remove it or turn online gifts off. Phone numbers (11+ digits) are allowed. An older note that still holds an account number has the digits hidden on guest pages. Couples can still leave online gifts off and show their bank details.
