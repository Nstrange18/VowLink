const mongoose = require("mongoose");
const EventWorkspace = require("../models/EventWorkspace");
const WorkspaceInvitation = require("../models/WorkspaceInvitation");
const RSVP = require("../models/RSVP");
const ModerationCase = require("../models/ModerationCase");
const L = require("../utils/eventLifecycle");
const { notifySafely, notifyAdmins } = require("./notifications");

// Event lifecycle and retention (Milestone 6).
//
// Safe by construction:
// - The scheduled job only sends advance notices and archives events, and
//   archiving is reversible (restore). It never deletes anything.
// - Guest-data and media cleanup are reported as "due" and only run when
//   called directly with ALLOW_RETENTION_DELETION=true outside production.
//   In production they always refuse.
// - Payment records (event purchases, entitlements, WhatsApp packs and
//   ledgers, vendor payments) are never touched.
function fail(status, code, message) { return Object.assign(new Error(message), { status, code }); }
const isId = (id) => mongoose.isValidObjectId(id);

async function ownedEvent(accountId, id) {
  if (!isId(id)) throw fail(404, "EVENT_NOT_FOUND", "Event not found.");
  const event = await EventWorkspace.findOne({ _id: id, ownerUserId: accountId, dataSource: "workspace" });
  if (!event) throw fail(404, "EVENT_NOT_FOUND", "Event not found.");
  return event;
}
const lifeOf = (event) => (event.lifecycle ? event.lifecycle.toObject?.() || { ...event.lifecycle } : {});
async function saveLife(event, patch, extra = {}) {
  event.lifecycle = { ...lifeOf(event), ...patch };
  for (const [key, value] of Object.entries(extra)) event.set(key, value);
  try { await event.save(); } catch (error) { if (error.name === "VersionError") throw fail(409, "EVENT_CHANGED", "This event changed in another tab. Reload and try again."); throw error; }
  return L.summary(event);
}
const notice = (event, kind, title, body, key) => notifySafely(event.ownerUserId, { audience: "organizer", kind: "event_retention", title, body, link: `/events/${event._id}/lifecycle`, dedupeKey: `lifecycle:${key}:${event._id}` });
const fmt = (date) => (date ? new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "");

// ---- Organizer actions -----------------------------------------------------
async function overview(accountId, id) {
  const event = await ownedEvent(accountId, id);
  const [guests, responses, photos] = await Promise.all([
    WorkspaceInvitation.countDocuments({ workspaceId: event._id }),
    RSVP.countDocuments({ workspaceId: event._id }),
    Promise.resolve((event.gallery?.photos?.length || 0) + (event.invitationSettings?.photo?.storageId ? 1 : 0)),
  ]);
  return { lifecycle: L.summary(event), revision: event.__v, data: { guests, responses, photos }, title: event.shared?.title || "" };
}
// Postpone (new date or "to be announced"), cancel, or bring back to normal.
async function setStatus(accountId, id, input = {}) {
  const event = await ownedEvent(accountId, id);
  if (event.__v !== input.revision) throw fail(409, "EVENT_CHANGED", "This event changed in another tab. Reload and try again.");
  if (lifeOf(event).archivedAt) throw fail(409, "EVENT_ARCHIVED", "Restore this event before changing it.");
  const status = input.status;
  if (!L.SCHEDULE_STATUSES.includes(status)) throw fail(400, "INVALID_STATUS", "Choose active, postponed or cancelled.");
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 500) : "";
  const current = lifeOf(event);
  const patch = { status, statusNote: note, statusChangedAt: new Date() };
  const extra = {};
  if (status === "cancelled") {
    if (current.status === "cancelled") throw fail(409, "ALREADY_CANCELLED", "This event is already cancelled.");
    patch.cancelledAt = new Date(); patch.dateToBeAnnounced = false;
  } else {
    patch.cancelledAt = undefined;
    const newDate = input.eventDate;
    if (status === "postponed" && input.dateToBeAnnounced === true) patch.dateToBeAnnounced = true;
    else patch.dateToBeAnnounced = false;
    if (newDate !== undefined && newDate !== null && newDate !== event.shared?.eventDate) {
      if (typeof newDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(newDate) || Number.isNaN(Date.parse(newDate))) throw fail(400, "INVALID_DATE", "Use a valid date.");
      if (L.endOfEventDay(newDate, event.shared?.timezone) <= new Date()) throw fail(400, "DATE_IN_PAST", "Choose a date that has not passed.");
      patch.previousDate = event.shared?.eventDate;
      extra["shared.eventDate"] = newDate;
      // A dated start/end belongs to the old date; clear it rather than keep a wrong time.
      extra["shared.startsAt"] = undefined; extra["shared.endsAt"] = undefined;
    } else if (status === "postponed" && !patch.dateToBeAnnounced) {
      throw fail(400, "NEW_DATE_REQUIRED", "Give the new date, or choose “new date to be announced”.");
    }
  }
  return { lifecycle: await saveLife(event, patch, extra), revision: event.__v };
}
async function archive(accountId, id) {
  const event = await ownedEvent(accountId, id);
  const state = L.stateOf(event);
  if (state === "archived") throw fail(409, "EVENT_ARCHIVED", "This event is already archived.");
  if (!["completed", "cancelled"].includes(state)) throw fail(409, "EVENT_NOT_OVER", "Only completed or cancelled events can be archived.");
  return { lifecycle: await saveLife(event, { archivedAt: new Date(), archivedBy: "owner" }), revision: event.__v };
}
async function restore(accountId, id) {
  const event = await ownedEvent(accountId, id);
  const current = lifeOf(event);
  if (!current.archivedAt) throw fail(409, "EVENT_NOT_ARCHIVED", "This event is not archived.");
  if (current.guestDataClearedAt) throw fail(409, "GUEST_DATA_CLEARED", "Guest details for this event were already removed, so it cannot be reopened.");
  return { lifecycle: await saveLife(event, { archivedAt: undefined, archivedBy: undefined, restoredAt: new Date() }), revision: event.__v };
}
async function requestDeletion(accountId, id, input = {}) {
  const event = await ownedEvent(accountId, id);
  if (lifeOf(event).deletionRequestedAt) throw fail(409, "ALREADY_REQUESTED", "Deletion was already requested for this event.");
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 500) : "";
  const result = await saveLife(event, { deletionRequestedAt: new Date(), deletionRequestNote: note });
  await notifyAdmins({ title: "Event deletion requested", body: `${event.shared?.title || "An event"}: the organizer asked for early deletion of guest data and media.`, link: `/super-admin/events/${event._id}`, dedupeKey: `deletion-request:${event._id}`, permission: "events.moderate" }).catch(() => {});
  return { lifecycle: result, revision: event.__v };
}
async function withdrawDeletion(accountId, id) {
  const event = await ownedEvent(accountId, id);
  if (!lifeOf(event).deletionRequestedAt) throw fail(409, "NOT_REQUESTED", "No deletion request is open.");
  return { lifecycle: await saveLife(event, { deletionRequestedAt: undefined, deletionRequestNote: "" }), revision: event.__v };
}
// A repeat (recurring) occurrence is a new draft: details and design are copied,
// guests, replies, photos and the paid plan are not. Each occurrence pays and
// is retained on its own dates.
async function repeat(accountId, id, input = {}) {
  const source = await ownedEvent(accountId, id);
  const date = input.eventDate;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw fail(400, "INVALID_DATE", "Choose the date of the next occurrence.");
  if (L.endOfEventDay(date, source.shared?.timezone) <= new Date()) throw fail(400, "DATE_IN_PAST", "Choose a date that has not passed.");
  const { draftLimit } = require("./eventSetup");
  if (await EventWorkspace.countDocuments({ ownerUserId: accountId, dataSource: "workspace", setupState: "draft" }) >= draftLimit()) throw fail(409, "DRAFT_LIMIT", "Finish or remove a draft before repeating this event.");
  const plain = source.toObject();
  const shared = { ...plain.shared, eventDate: date }; delete shared.startsAt; delete shared.endsAt; delete shared.rsvpDeadline;
  const design = plain.invitationSettings ? { ...plain.invitationSettings, published: false } : undefined;
  if (design) { delete design.photo; delete design.registration; }
  const seriesId = lifeOf(source).seriesId || source._id;
  const copy = await EventWorkspace.create({ ownerUserId: accountId, type: source.type, setupState: "draft", shared,
    ...(plain.wedding ? { wedding: plain.wedding } : {}), ...(plain.birthday ? { birthday: plain.birthday } : {}), ...(plain.host ? { host: plain.host } : {}),
    ...(design ? { invitationSettings: design } : {}), ...(plain.schedule?.length ? { schedule: plain.schedule } : {}), ...(plain.faq ? { faq: plain.faq } : {}),
    lifecycle: { status: "active", seriesId, occurrenceOf: source._id } });
  if (!lifeOf(source).seriesId) await saveLife(source, { seriesId });
  return { event: { id: copy._id, title: copy.shared.title, eventDate: copy.shared.eventDate } };
}
// Owner data export: everything the organizer entered or collected for this
// event, as JSON. Payment receipts are summarised (no provider payloads).
async function exportData(accountId, id) {
  const event = await ownedEvent(accountId, id);
  const [guests, responses, purchases] = await Promise.all([
    WorkspaceInvitation.find({ workspaceId: event._id }).lean(),
    RSVP.find({ workspaceId: event._id }).lean(),
    require("../models/EventPurchase").find({ workspaceId: event._id }).select("reference tier kind amountKobo currency status paidAt createdAt").lean(),
  ]);
  const responseBy = new Map(responses.map((r) => [String(r.invitationId), r]));
  return {
    exportedAt: new Date().toISOString(),
    format: "vowlink-event-export-v1",
    event: { id: String(event._id), type: event.type, title: event.shared?.title, details: event.shared, wedding: event.wedding, birthday: event.birthday, host: event.host,
      schedule: event.schedule || [], faq: event.faq || null, gifts: event.gifts || null, lifecycle: L.summary(event),
      gallery: (event.gallery?.photos || []).map((p) => ({ url: p.url, caption: p.caption || "", addedAt: p.addedAt })), invitationPhoto: event.invitationSettings?.photo?.url || null },
    guests: guests.map((g) => {
      const r = responseBy.get(String(g._id));
      return { name: g.guestName, phone: g.phoneNumber || "", email: g.email || "", group: g.group || "", category: g.category, allowedGuests: g.allowedGuests, source: g.source,
        removed: Boolean(g.revokedAt), checkedIn: Boolean(g.checkedIn), checkedInAt: g.checkedInAt || null,
        response: r ? { attending: r.attending, people: r.numberOfGuests, meal: r.mealPreference, message: r.message || "", at: r.updatedAt } : null };
    }),
    payments: purchases.map((p) => ({ reference: p.reference, plan: p.tier, kind: p.kind, amountNgn: (p.amountKobo || 0) / 100, status: p.status, paidAt: p.paidAt || null })),
  };
}

// ---- Retention scan (the job and the admin preview) ------------------------
// Returns the steps due at `now`. With apply=true it sends notices and
// archives; cleanup steps are always only reported.
async function scan({ now = new Date(), apply = false, admin = null } = {}) {
  const events = await EventWorkspace.find({ dataSource: "workspace", $or: [{ "shared.eventDate": { $exists: true } }, { "lifecycle.cancelledAt": { $exists: true } }] })
    .select("ownerUserId type setupState shared invitationSettings.published invitationSettings.photo gallery lifecycle adminRestriction").lean();
  const held = new Set((await ModerationCase.find({ targetType: "event", status: { $in: ["open", "in_review"] } }).select("targetId").lean()).map((c) => String(c.targetId)));
  const steps = [];
  for (const event of events) {
    const dates = L.retentionDates(event);
    if (!dates.endedAt || dates.endedAt > now) continue;
    const life = event.lifecycle || {};
    const base = { eventId: String(event._id), title: event.shared?.title || "Untitled event", state: L.stateOf(event, now) };
    // Events under an open moderation case are on hold: evidence is kept.
    const onHold = held.has(String(event._id)) || Boolean(event.adminRestriction?.restricted);
    const at = (date, days) => L.addDays(date, -days);
    if (!life.archivedAt) {
      if (now >= dates.archiveAt) steps.push({ ...base, step: "archive", due: dates.archiveAt });
      else if (now >= at(dates.archiveAt, L.POLICY.archiveNoticeDays)) steps.push({ ...base, step: "archive_notice", due: dates.archiveAt });
    }
    if (!life.guestDataClearedAt) {
      if (now >= dates.guestDataAt) steps.push({ ...base, step: "guest_data_cleanup_due", due: dates.guestDataAt, onHold });
      else if (now >= at(dates.guestDataAt, L.POLICY.guestDataNoticeDays)) steps.push({ ...base, step: "guest_data_notice", due: dates.guestDataAt });
    }
    const hasMedia = (event.gallery?.photos?.length || 0) > 0 || Boolean(event.invitationSettings?.photo?.storageId);
    if (!life.mediaClearedAt && hasMedia) {
      if (now >= dates.mediaAt) steps.push({ ...base, step: "media_cleanup_due", due: dates.mediaAt, onHold });
      else if (now >= at(dates.mediaAt, L.POLICY.mediaNoticeDays)) steps.push({ ...base, step: "media_notice", due: dates.mediaAt });
    }
    if (life.deletionRequestedAt && !life.guestDataClearedAt) steps.push({ ...base, step: "deletion_requested", due: life.deletionRequestedAt, onHold });
  }
  const applied = [];
  if (apply) {
    for (const s of steps) {
      const event = { _id: s.eventId, ownerUserId: events.find((e) => String(e._id) === s.eventId).ownerUserId };
      if (s.step === "archive_notice") { await notice(event, s.step, "Your event will be archived soon", `“${s.title}” will be archived on ${fmt(s.due)}. Guest links close then. Download your data or restore it any time before guest details are removed.`, `archive:${s.due.toISOString().slice(0, 10)}`); applied.push(s); }
      if (s.step === "guest_data_notice") { await notice(event, s.step, "Guest details will be removed", `Guest names and contact details for “${s.title}” are due to be removed on ${fmt(s.due)}. Download your guest list before then. Payment records are kept.`, "guest-data"); applied.push(s); }
      if (s.step === "media_notice") { await notice(event, s.step, "Event photos will be removed", `Photos for “${s.title}” are due to be removed on ${fmt(s.due)}. Download any you want to keep.`, "media"); applied.push(s); }
      if (s.step === "archive") {
        const done = await EventWorkspace.updateOne({ _id: s.eventId, "lifecycle.archivedAt": { $exists: false } }, { $set: { "lifecycle.archivedAt": now, "lifecycle.archivedBy": "system" } });
        if (done.modifiedCount) { await notice(event, s.step, "Your event was archived", `“${s.title}” was archived. Guest links are closed. You can still view it, download data or restore it.`, "archived"); applied.push(s); }
      }
    }
    if (admin) await require("./adminAudit").record(admin, { action: "lifecycle.run", targetType: "platform", targetId: "lifecycle", summary: `Ran lifecycle job: ${applied.length} notices or archives`, after: { applied: applied.length, due: steps.length } });
  }
  const counts = steps.reduce((acc, s) => ({ ...acc, [s.step]: (acc[s.step] || 0) + 1 }), {});
  return { now, mode: apply ? "apply" : "dry_run", deletionEnabled: L.retentionDeletionAllowed(), counts, steps, applied: applied.length };
}

// ---- Irreversible cleanup (guarded; not authorised for production) ---------
async function cleanupPreview(id) {
  if (!isId(id)) throw fail(404, "EVENT_NOT_FOUND", "Event not found.");
  const event = await EventWorkspace.findOne({ _id: id, dataSource: "workspace" }).lean();
  if (!event) throw fail(404, "EVENT_NOT_FOUND", "Event not found.");
  const [guests, responses] = await Promise.all([WorkspaceInvitation.countDocuments({ workspaceId: event._id }), RSVP.countDocuments({ workspaceId: event._id })]);
  const photos = (event.gallery?.photos?.length || 0) + (event.invitationSettings?.photo?.storageId ? 1 : 0);
  return { eventId: String(event._id), guests, responses, photos, dates: L.retentionDates(event), deletionEnabled: L.retentionDeletionAllowed(),
    keeps: ["Event details and settings", "Guest and response counts", "Payment records (plans, upgrades, WhatsApp packs and ledgers)", "WhatsApp opt-outs", "Admin audit log"] };
}
function assertDeletionAllowed() {
  if (!L.retentionDeletionAllowed()) throw fail(403, "RETENTION_DELETION_DISABLED", "Retention cleanup is in dry-run mode. Irreversible cleanup has not been authorised.");
}
// Replaces guest names and contact details; keeps counts, replies (yes/no and
// party size), check-in totals and every payment record.
async function clearGuestData(id, { actor = "system" } = {}) {
  assertDeletionAllowed();
  const event = await EventWorkspace.findOne({ _id: id, dataSource: "workspace" });
  if (!event) throw fail(404, "EVENT_NOT_FOUND", "Event not found.");
  if (L.stateOf(event) !== "archived") throw fail(409, "EVENT_NOT_ARCHIVED", "Only archived events can have guest data removed.");
  const guests = await WorkspaceInvitation.find({ workspaceId: event._id }).select("_id").lean();
  let n = 0;
  for (const g of guests) {
    n += 1;
    await WorkspaceInvitation.updateOne({ _id: g._id }, { $set: { guestName: `Guest ${n}`, phoneNumber: "", email: "", group: "", greeting: "", customMessage: "" }, $unset: { checkInToken: 1, whatsappShares: 1 } });
  }
  await RSVP.updateMany({ workspaceId: event._id }, { $set: { guestName: "Removed", phone: "removed", guestEmail: "", message: "" } });
  await require("../models/WhatsAppEventSend").updateMany({ workspaceId: event._id }, { $set: { guestName: "" } });
  event.lifecycle = { ...lifeOf(event), guestDataClearedAt: new Date() };
  await event.save();
  return { cleared: guests.length, actor };
}
async function clearMedia(id, { actor = "system" } = {}) {
  assertDeletionAllowed();
  const event = await EventWorkspace.findOne({ _id: id, dataSource: "workspace" });
  if (!event) throw fail(404, "EVENT_NOT_FOUND", "Event not found.");
  if (L.stateOf(event) !== "archived") throw fail(409, "EVENT_NOT_ARCHIVED", "Only archived events can have media removed.");
  const { mediaStorage } = require("./mediaStorage");
  const ids = [...(event.gallery?.photos || []).map((p) => p.storageId), event.invitationSettings?.photo?.storageId].filter(Boolean);
  for (const storageId of ids) await mediaStorage().destroy(storageId).catch(() => {});
  if (event.gallery?.photos?.length) event.gallery.photos = [];
  if (event.invitationSettings?.photo) event.invitationSettings.photo = undefined;
  event.lifecycle = { ...lifeOf(event), mediaClearedAt: new Date() };
  await event.save();
  return { removed: ids.length, actor };
}

// ---- Scheduler --------------------------------------------------------------
let timer = null;
function startLifecycleScheduler() {
  const mode = L.lifecycleJobMode();
  if (mode === "off" || timer) return mode;
  const tick = () => scan({ apply: mode === "apply" }).then((r) => console.log(`Event lifecycle ${r.mode}: ${r.steps.length} steps due, ${r.applied} applied.`)).catch((e) => console.warn("Event lifecycle job failed:", e.message));
  timer = setInterval(tick, 6 * 60 * 60 * 1000); timer.unref?.();
  setTimeout(tick, 30 * 1000).unref?.();
  return mode;
}

module.exports = { overview, setStatus, archive, restore, requestDeletion, withdrawDeletion, repeat, exportData, scan, cleanupPreview, clearGuestData, clearMedia, startLifecycleScheduler, fail };
