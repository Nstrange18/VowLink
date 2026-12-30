// Postpone and cancel for original weddings (December 2026). The same three schedule
// statuses and guest rules as event workspaces (utils/eventLifecycle.js): postponed weddings
// keep RSVPs open with a notice; cancelled weddings show a notice and stop new RSVPs, new
// payments and automated sends. Nothing is deleted, every change can be undone, and no
// retention, archiving or cleanup job applies to original weddings.
const STATUSES = ["active", "postponed", "cancelled"];
const life = (user) => user?.weddingLifecycle || {};
const statusOf = (user) => (STATUSES.includes(life(user).status) ? life(user).status : "active");
const isCancelled = (user) => statusOf(user) === "cancelled";

function guestNotice(user) {
  const l = life(user);
  const status = statusOf(user);
  const note = l.note || "";
  if (status === "cancelled") return { state: "cancelled", rsvp: false, note, dateToBeAnnounced: false, previousDate: null,
    notice: "This wedding has been cancelled. Thank you for your love and support. Please contact the couple with any questions." };
  if (status === "postponed") return { state: "postponed", rsvp: true, note, dateToBeAnnounced: Boolean(l.dateToBeAnnounced), previousDate: l.previousDate || null,
    notice: l.dateToBeAnnounced ? "This wedding has been postponed. The couple will share the new date soon." : "This wedding has a new date. Please check the details and update your reply if your plans change." };
  return { state: "active", rsvp: true, note: "", dateToBeAnnounced: false, previousDate: null, notice: "" };
}

const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
function assertNotCancelled(user, action = "This") {
  if (isCancelled(user)) throw fail(409, "WEDDING_CANCELLED", `${action} is switched off because this wedding is cancelled. Restore the wedding in Settings to turn it back on.`);
}

// Validates a status change and returns the fields to $set and $unset on the couple.
function statusChange(user, input = {}, now = new Date()) {
  if (!input || typeof input !== "object" || Object.keys(input).some((key) => !["status", "note", "weddingDate", "dateToBeAnnounced"].includes(key))) throw fail(400, "INVALID", "Unexpected request fields.");
  const status = input.status;
  if (!STATUSES.includes(status)) throw fail(400, "INVALID_STATUS", "Choose active, postponed or cancelled.");
  if (input.note !== undefined && typeof input.note !== "string") throw fail(400, "INVALID_NOTE", "Check the note for guests.");
  const note = (input.note || "").trim();
  if (note.length > 500) throw fail(400, "INVALID_NOTE", "Keep the note for guests under 500 characters.");
  const current = statusOf(user);
  const set = { "weddingLifecycle.status": status, "weddingLifecycle.note": status === "active" ? "" : note, "weddingLifecycle.statusChangedAt": now };
  const unset = {};
  if (status === "cancelled") {
    if (current === "cancelled") throw fail(409, "ALREADY_CANCELLED", "This wedding is already cancelled.");
    set["weddingLifecycle.cancelledAt"] = now; set["weddingLifecycle.dateToBeAnnounced"] = false;
    return { set, unset };
  }
  unset["weddingLifecycle.cancelledAt"] = 1;
  const tba = status === "postponed" && input.dateToBeAnnounced === true;
  set["weddingLifecycle.dateToBeAnnounced"] = tba;
  if (input.weddingDate !== undefined && input.weddingDate !== null && !tba) {
    if (typeof input.weddingDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.weddingDate) || Number.isNaN(Date.parse(input.weddingDate))) throw fail(400, "INVALID_DATE", "Use a valid date.");
    const next = new Date(`${input.weddingDate}T00:00:00.000Z`);
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    if (next < today) throw fail(400, "DATE_IN_PAST", "Choose a date that has not passed.");
    const previous = user.weddingDate ? new Date(user.weddingDate) : null;
    if (!previous || previous.getTime() !== next.getTime()) {
      set.weddingDate = next;
      if (previous) set["weddingLifecycle.previousDate"] = previous;
      // A new date means a fresh wedding-day email on that day.
      set.weddingEmailSent = false;
    }
  } else if (status === "postponed" && !tba) {
    throw fail(400, "NEW_DATE_REQUIRED", "Give the new date, or choose “new date to be announced”.");
  }
  if (status === "active") unset["weddingLifecycle.previousDate"] = 1;
  return { set, unset };
}

const publicStatus = (user) => {
  const l = life(user);
  return { status: statusOf(user), note: l.note || "", dateToBeAnnounced: Boolean(l.dateToBeAnnounced), previousDate: l.previousDate || null,
    cancelledAt: l.cancelledAt || null, statusChangedAt: l.statusChangedAt || null, guest: guestNotice(user) };
};

module.exports = { STATUSES, statusOf, isCancelled, guestNotice, assertNotCancelled, statusChange, publicStatus };
