// Event lifecycle and retention policy (Milestone 6).
//
// Lifecycle: draft -> published -> completed -> archived, plus the organizer's
// own schedule status (postponed or cancelled). The state is derived from
// stored facts every time, so a date change or a restore never leaves a stale
// state behind.
//
// Retention (approved direction, deletion NOT authorised yet):
//   archive 30 days after the event ends (reversible),
//   guest personal data becomes due for cleanup at 90 days,
//   unnecessary event media becomes due for cleanup at 180 days.
// Organizers are told in advance. Payment records are never part of cleanup.
const DAY = 24 * 60 * 60 * 1000;
const POLICY = Object.freeze({
  archiveAfterDays: 30,
  guestDataAfterDays: 90,
  mediaAfterDays: 180,
  // Advance notices before each step.
  archiveNoticeDays: 7,
  guestDataNoticeDays: 14,
  mediaNoticeDays: 14,
  // After an owner or admin restores an archived event, automation waits this long.
  restoreGraceDays: 30,
});
const SCHEDULE_STATUSES = ["active", "postponed", "cancelled"];

function zoneOffsetMs(timestamp, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(timestamp)).filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - timestamp;
}
// The instant the event's calendar day ends in its own timezone.
function endOfEventDay(eventDate, timeZone = "Africa/Lagos") {
  if (typeof eventDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return null;
  const [y, m, d] = eventDate.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d + 1);
  let zone = timeZone;
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); } catch { zone = "Africa/Lagos"; }
  return new Date(guess - zoneOffsetMs(guess, zone));
}
const life = (event) => event?.lifecycle || {};
const scheduleStatus = (event) => SCHEDULE_STATUSES.includes(life(event).status) ? life(event).status : "active";

// When the event is over, for retention purposes. A postponed event without a
// new date has not ended. A cancelled event "ends" when it was cancelled.
function endedAt(event) {
  const status = scheduleStatus(event);
  if (status === "cancelled") return life(event).cancelledAt ? new Date(life(event).cancelledAt) : null;
  if (status === "postponed" && life(event).dateToBeAnnounced) return null;
  if (event?.shared?.endsAt) return new Date(event.shared.endsAt);
  return endOfEventDay(event?.shared?.eventDate, event?.shared?.timezone);
}
function stateOf(event, now = new Date()) {
  if (event?.dataSource === "legacy_user") return "original_wedding";
  if (life(event).archivedAt) return "archived";
  const status = scheduleStatus(event);
  if (status === "cancelled") return "cancelled";
  const end = endedAt(event);
  if (event?.setupState === "ready" && end && end <= now) return "completed";
  if (status === "postponed") return "postponed";
  if (event?.setupState === "ready" && event?.invitationSettings?.published) return "published";
  return "draft";
}
const addDays = (date, days) => (date ? new Date(date.getTime() + days * DAY) : null);
// Retention dates. Restoring an archived event pushes the next archive back.
function retentionDates(event) {
  const base = endedAt(event);
  if (!base || event?.dataSource === "legacy_user") return { endedAt: null, archiveAt: null, guestDataAt: null, mediaAt: null };
  let archiveAt = addDays(base, POLICY.archiveAfterDays);
  const restored = life(event).restoredAt ? addDays(new Date(life(event).restoredAt), POLICY.restoreGraceDays) : null;
  if (restored && restored > archiveAt) archiveAt = restored;
  return { endedAt: base, archiveAt, guestDataAt: addDays(base, POLICY.guestDataAfterDays), mediaAt: addDays(base, POLICY.mediaAfterDays) };
}
// What guests and organizers may still do.
function guestAccess(event, now = new Date()) {
  const state = stateOf(event, now);
  if (state === "archived") return { open: false, rsvp: false, reason: "ended", message: "Thank you for being part of it. Guest links for this event are now closed." };
  if (state === "cancelled") return { open: true, rsvp: false, reason: "cancelled", message: "This event has been cancelled. Please contact the organizer with any questions." };
  if (state === "completed") return { open: true, rsvp: false, reason: "ended", message: "This event has taken place. Replies are closed." };
  if (state === "postponed") return { open: true, rsvp: true, reason: "postponed", message: life(event).dateToBeAnnounced ? "This event has been postponed. A new date will be shared soon." : "This event has a new date. Please check the details and update your reply if needed." };
  if (life(event).previousDate) return { open: true, rsvp: true, reason: "rescheduled", message: "This event has moved to a new date. Please check the details and update your reply if needed." };
  return { open: true, rsvp: true, reason: null, message: "" };
}
// True in production, always: the job and the console can never run irreversible cleanup there.
const isProduction = () => process.env.NODE_ENV === "production";
// Irreversible cleanup needs an explicit switch and never runs in production.
function retentionDeletionAllowed() {
  return !isProduction() && process.env.ALLOW_RETENTION_DELETION === "true";
}
// Scheduler mode: off (default), dry_run (report only) or apply (notices and reversible archiving only).
function lifecycleJobMode() {
  const mode = process.env.EVENT_LIFECYCLE_JOBS;
  return ["dry_run", "apply"].includes(mode) ? mode : "off";
}
function summary(event, now = new Date()) {
  const dates = retentionDates(event);
  const l = life(event);
  return {
    state: stateOf(event, now),
    scheduleStatus: scheduleStatus(event),
    statusNote: l.statusNote || "",
    dateToBeAnnounced: Boolean(l.dateToBeAnnounced),
    previousDate: l.previousDate || null,
    cancelledAt: l.cancelledAt || null,
    archivedAt: l.archivedAt || null,
    archivedBy: l.archivedBy || null,
    restoredAt: l.restoredAt || null,
    deletionRequestedAt: l.deletionRequestedAt || null,
    guestDataClearedAt: l.guestDataClearedAt || null,
    mediaClearedAt: l.mediaClearedAt || null,
    seriesId: l.seriesId || null,
    occurrenceOf: l.occurrenceOf || null,
    ...dates,
    policy: { ...POLICY, deletionEnabled: retentionDeletionAllowed() },
    guest: guestAccess(event, now),
  };
}
module.exports = { POLICY, SCHEDULE_STATUSES, DAY, endOfEventDay, endedAt, stateOf, retentionDates, guestAccess, summary, retentionDeletionAllowed, lifecycleJobMode, isProduction, addDays };
