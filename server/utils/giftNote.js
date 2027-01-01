// With online gifts on, every gift should go through checkout, so the note to guests may not
// carry a bank account number (owner decision, 1 January 2027). Nigerian account numbers
// (NUBAN) have 10 digits; spaces, dashes and dots between them are ignored. Phone numbers
// (11 or more digits) and dates or amounts are left alone. Couples who want plain transfers
// can leave online gifts off and show their bank details instead.
const NOTE_ACCOUNT_MESSAGE = "Remove the account number from your gift note. With online gifts on, guests give through VowLink checkout. To show bank details instead, turn online gifts off.";

// Runs of digits, allowing single spaces, dashes or dots between them.
const DIGIT_RUN = /\d(?:[ .-]?\d)*/g;

function noteHasAccountNumber(note) {
  if (typeof note !== "string" || !note) return false;
  return (note.match(DIGIT_RUN) || []).some((run) => run.replace(/\D/g, "").length === 10);
}

// For guest pages: if an old note still holds an account number while online gifts are on,
// hide the digits rather than show them.
function guestNote(note, online) {
  if (!online || !noteHasAccountNumber(note)) return note || "";
  return note.replace(DIGIT_RUN, (run) => (run.replace(/\D/g, "").length === 10 ? "**********" : run));
}

module.exports = { NOTE_ACCOUNT_MESSAGE, noteHasAccountNumber, guestNote };
