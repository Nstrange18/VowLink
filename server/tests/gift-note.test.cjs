const { noteHasAccountNumber, guestNote } = require("../utils/giftNote");

describe("gift note account number check", () => {
  test("finds 10-digit account numbers, with or without spaces and dashes", () => {
    for (const note of ["Zenith 1000000001", "Acct: 100 000 0001 (GTB)", "1000-000-001", "send to 1000.000.001 please"]) expect(noteHasAccountNumber(note)).toBe(true);
  });
  test("leaves phone numbers, dates and amounts alone", () => {
    for (const note of ["", "Call 08012345678", "+234 801 234 5678", "Wedding on 12/06/2027", "Gifts from NGN 5,000", "Thank you!", null]) expect(noteHasAccountNumber(note)).toBe(false);
  });
  test("guest pages hide an old account number only while online gifts are on", () => {
    expect(guestNote("Pay 1000000001 thanks", true)).toBe("Pay ********** thanks");
    expect(guestNote("Pay 1000000001 thanks", false)).toBe("Pay 1000000001 thanks");
    expect(guestNote("Call 08012345678", true)).toBe("Call 08012345678");
  });
});
