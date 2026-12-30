const crypto = require("node:crypto");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const EventWorkspace = require("../models/EventWorkspace");
const WorkspaceInvitation = require("../models/WorkspaceInvitation");
const RSVP = require("../models/RSVP");
const User = require("../models/User");
const { runRsvpTransaction } = require("../utils/rsvpTransactions");
const { currentSort } = require("../utils/rsvpState");
const { requireFeature, featureAccess, attachEntitlement } = require("../utils/workspaceFeatures");

// Event-day entry for new workspaces. Mirrors the legacy wedding flow (QR
// capability + owner session or usher PIN, RSVP eligibility, no duplicate
// entry) without touching legacy Invitation tokens or /check-in links.
const fail = (status, message) => Object.assign(new Error(message), { status });
const TOKEN = /^[a-f0-9]{48}$/;
const ACCESS_TYPE = "workspace_check_in";
const notFound = () => fail(404, "Invalid or expired check-in QR code.");
const ready = (accountId, id) => require("./workspaceInvitations").ready(accountId, id);

async function ensureCheckInToken(guest) {
  if (guest.checkInToken) return guest.checkInToken;
  for (let attempt = 0; attempt < 3; attempt++) {
    const token = crypto.randomBytes(24).toString("hex");
    try {
      const updated = await WorkspaceInvitation.findOneAndUpdate({ _id: guest._id, checkInToken: { $exists: false } }, { $set: { checkInToken: token } }, { returnDocument: "after" });
      if (updated) return updated.checkInToken;
      return (await WorkspaceInvitation.findById(guest._id).select("checkInToken")).checkInToken;
    } catch (error) { if (error.code !== 11000) throw error; }
  }
  throw fail(503, "Could not prepare the entry QR. Please retry.");
}
// Ready, owned, live event for a guest; fails closed if the owner was deleted.
// Cancelled and archived events stop event-day entry (Milestone 6 lifecycle).
const OPEN_FOR_ENTRY = { "lifecycle.archivedAt": { $exists: false }, "lifecycle.status": { $ne: "cancelled" } };
async function eventForGuest(guest, session) {
  if (!guest) throw notFound();
  if (!await User.exists({ _id: guest.userId, role: "user" }).session(session || null)) throw notFound();
  const event = await EventWorkspace.findOne({ _id: guest.workspaceId, ownerUserId: guest.userId, dataSource: "workspace", setupState: "ready", ...OPEN_FOR_ENTRY })
    .select("+checkInPinHash").session(session || null);
  if (!event) throw notFound();
  return attachEntitlement(event, session);
}
async function guestByToken(token) {
  if (typeof token !== "string" || !TOKEN.test(token)) throw notFound();
  const guest = await WorkspaceInvitation.findOne({ checkInToken: token, revokedAt: null });
  const event = await eventForGuest(guest);
  if (!featureAccess(event, "checkIn").available) throw fail(403, "Guest entry check-in is not available for this event.");
  return { guest, event };
}
const currentResponse = (guest, session) => RSVP.findOne({ workspaceId: guest.workspaceId, invitationId: guest._id }).sort(currentSort).session(session || null);
const eligibilityIssue = (response) => !response ? "This guest has not submitted their RSVP yet. Ask them to RSVP before checking them in."
  : response.attending !== "Yes" || !(response.numberOfGuests > 0) ? "This guest RSVP'd that they are not attending, so they cannot be checked in." : "";
const entryView = (guest, response) => ({ guestName: guest.guestName, category: guest.category, allowedGuests: guest.allowedGuests,
  confirmedGuests: response?.attending === "Yes" ? response.numberOfGuests : 0, response: response ? response.attending : null,
  checkedIn: Boolean(guest.checkedIn), checkedInAt: guest.checkedInAt || null, checkedInVia: guest.checkedIn ? guest.checkedInVia || null : null });

// Who may act: the event owner's session, or an usher access token tied to
// this event and the PIN version it was issued for (PIN change revokes it).
function bearerClaims(header) {
  const token = typeof header === "string" && header.match(/^Bearer (.+)$/)?.[1];
  if (!token) return null;
  try { return jwt.verify(token, process.env.JWT_SECRET); } catch { return null; }
}
async function actor(event, { authorization, accessToken }) {
  const claims = bearerClaims(authorization);
  if (claims?.id && String(claims.id) === String(event.ownerUserId) && claims.type === undefined) return "owner";
  if (typeof accessToken !== "string") return null;
  try {
    const decoded = jwt.verify(accessToken, process.env.JWT_SECRET);
    if (decoded.type !== ACCESS_TYPE || decoded.workspaceId !== String(event._id) || !event.checkInPinHash || !event.checkInPinUpdatedAt) return null;
    return decoded.pinUpdatedAt === event.checkInPinUpdatedAt.toISOString() ? "pin" : null;
  } catch { return null; }
}

// Serialized with RSVP writes on the same invitation; the conditional update
// makes a second scan a no-op rather than a duplicate entry.
async function changeEntry(guestId, workspaceId, via, action) {
  return runRsvpTransaction(guestId, async (session) => {
    if (!session) throw fail(503, "Event check-in requires a replica-set database.");
    const guest = await WorkspaceInvitation.findOne({ _id: guestId, workspaceId, revokedAt: null }).session(session);
    if (!guest) throw fail(404, "Guest not found.");
    const response = await currentResponse(guest, session);
    if (action === "checked_in") {
      if (guest.checkedIn) return { message: "Guest was already checked in.", duplicate: true, guest: entryView(guest, response) };
      const issue = eligibilityIssue(response);
      if (issue) throw fail(409, issue);
    } else if (!guest.checkedIn) return { message: "Guest is already marked as not checked in.", guest: entryView(guest, response) };
    const at = new Date();
    const set = action === "checked_in" ? { checkedIn: true, checkedInAt: at, checkedInVia: via } : { checkedIn: false };
    const updated = await WorkspaceInvitation.findOneAndUpdate({ _id: guest._id, checkedIn: action !== "checked_in" },
      { $set: set, ...(action === "reset" ? { $unset: { checkedInAt: 1, checkedInVia: 1 } } : {}), $push: { checkInHistory: { action, at, via } }, $inc: { rsvpRevision: 1 } },
      { session, returnDocument: "after" });
    if (!updated) throw fail(409, "This guest changed during check-in. Please retry.");
    return { message: action === "checked_in" ? "Guest checked in successfully." : "Guest check-in has been undone.", guest: entryView(updated, response) };
  });
}

// ---- Guest QR / usher endpoints (capability token) ----
async function preview(token) {
  const { guest, event } = await guestByToken(token);
  const tableName = (await require("./workspaceSeating").tableNames(event._id, [guest._id])).get(String(guest._id)) || null;
  return { event: { title: event.shared.title, type: event.type, eventDate: event.shared.eventDate }, pinEnabled: Boolean(event.checkInPinHash), guest: { ...entryView(guest, await currentResponse(guest)), tableName } };
}
async function access(token, pin) {
  const { event } = await guestByToken(token);
  return issueAccess(event, pin);
}
// Usher search mode entered from the organizer's staff link (event ID + PIN).
async function accessByEvent(workspaceId, pin) {
  if (!mongoose.isValidObjectId(workspaceId)) throw fail(403, "Invalid check-in PIN.");
  const event = await EventWorkspace.findOne({ _id: workspaceId, dataSource: "workspace", setupState: "ready", ...OPEN_FOR_ENTRY }).select("+checkInPinHash");
  // The usher page (Plus and Pro): ushers scan passes there; guest search on it is Pro.
  if (!event || !await User.exists({ _id: event.ownerUserId, role: "user" }) || !featureAccess(await attachEntitlement(event), "checkIn").available) throw fail(403, "Invalid check-in PIN.");
  return issueAccess(event, pin);
}
async function issueAccess(event, pin) {
  if (!event.checkInPinHash || !event.checkInPinUpdatedAt) throw fail(403, "This event has not enabled check-in PIN access yet.");
  if (typeof pin !== "string" || !/^\d{4,8}$/.test(pin.trim()) || !await bcrypt.compare(pin.trim(), event.checkInPinHash)) throw fail(403, "Invalid check-in PIN.");
  const accessToken = jwt.sign({ type: ACCESS_TYPE, workspaceId: String(event._id), pinUpdatedAt: event.checkInPinUpdatedAt.toISOString() }, process.env.JWT_SECRET, { expiresIn: "18h" });
  const search = featureAccess(await attachEntitlement(event), "staffCheckIn").available;
  return { accessToken, expiresIn: "18h", workspaceId: String(event._id), eventTitle: event.shared.title, search };
}
async function scanCheckIn(token, credentials) {
  const { guest, event } = await guestByToken(token);
  // A scanner opened for one event must not admit a pass from another, even for the same organizer.
  if (credentials.expectedEvent && String(credentials.expectedEvent) !== String(event._id)) throw fail(409, "This QR code belongs to a different event.");
  const via = await actor(event, credentials);
  if (!via) throw fail(403, "Enter the event check-in PIN before checking in guests.");
  return changeEntry(guest._id, event._id, via, "checked_in");
}

// ---- Usher search mode (PIN access token only) ----
async function staffEvent(accessToken) {
  let decoded;
  try { decoded = jwt.verify(String(accessToken || ""), process.env.JWT_SECRET); } catch { throw fail(403, "Enter the event check-in PIN to continue."); }
  if (decoded.type !== ACCESS_TYPE || !mongoose.isValidObjectId(decoded.workspaceId)) throw fail(403, "Enter the event check-in PIN to continue.");
  const event = await EventWorkspace.findOne({ _id: decoded.workspaceId, dataSource: "workspace", setupState: "ready", ...OPEN_FOR_ENTRY }).select("+checkInPinHash");
  if (!event || !await User.exists({ _id: event.ownerUserId, role: "user" })) throw fail(403, "Enter the event check-in PIN to continue.");
  if (!featureAccess(await attachEntitlement(event), "staffCheckIn").available) throw Object.assign(fail(403, "Usher guest search is included in Pro."), { code: "USHER_SEARCH_PRO" });
  if (await actor(event, { accessToken }) !== "pin") throw fail(403, "Check-in access expired. Enter the current event PIN.");
  return event;
}
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
async function searchGuests(workspaceId, query, status, limit = 50) {
  const filter = { workspaceId, revokedAt: null };
  const text = typeof query === "string" ? query.trim().slice(0, 80) : "";
  if (text) filter.guestName = { $regex: escapeRegex(text), $options: "i" };
  if (status === "checked_in") filter.checkedIn = true;
  if (status === "not_checked_in") filter.checkedIn = { $ne: true };
  const guests = await WorkspaceInvitation.find(filter).sort({ checkedIn: 1, guestName: 1 }).limit(limit);
  const responses = await RSVP.find({ workspaceId, invitationId: { $in: guests.map((guest) => guest._id) } }).sort(currentSort).lean();
  const current = new Map();
  for (const item of responses) if (!current.has(String(item.invitationId))) current.set(String(item.invitationId), item);
  const tables = await require("./workspaceSeating").tableNames(workspaceId, guests.map((guest) => guest._id));
  return guests.map((guest) => ({ id: String(guest._id), ...entryView(guest, current.get(String(guest._id))), tableName: tables.get(String(guest._id)) || null }));
}
async function staffSearch({ accessToken, query, status }) {
  const event = await staffEvent(accessToken);
  return { event: { id: String(event._id), title: event.shared.title, type: event.type }, guests: await searchGuests(event._id, query, status) };
}
async function staffChange(guestId, accessToken, action) {
  const event = await staffEvent(accessToken);
  if (!mongoose.isValidObjectId(guestId)) throw fail(404, "Guest not found.");
  return changeEntry(guestId, event._id, "pin", action);
}

// ---- Owner management ----
async function ownerEvent(accountId, id) {
  const event = await ready(accountId, id);
  requireFeature(event, "checkIn");
  return attachEntitlement(await EventWorkspace.findById(event._id).select("+checkInPinHash"));
}
async function ownerSummary(accountId, id, { query, status } = {}) {
  const event = await ownerEvent(accountId, id);
  const guests = await searchGuests(event._id, query, status);
  const tokens = new Map((await WorkspaceInvitation.find({ _id: { $in: guests.map((guest) => guest.id) } }).select("checkInToken")).map((guest) => [String(guest._id), guest]));
  for (const guest of guests) {
    // Only confirmed attendees get an entry QR, matching the guest page.
    guest.checkInToken = guest.response === "Yes" && guest.confirmedGuests > 0 ? await ensureCheckInToken(tokens.get(guest.id)) : null;
  }
  // Totals cover the whole event, not just the filtered/limited list.
  const all = await searchGuests(event._id, "", "all", 100000);
  const eligible = all.filter((guest) => guest.response === "Yes" && guest.confirmedGuests > 0), arrived = all.filter((guest) => guest.checkedIn);
  const totals = { eligible: eligible.length, checkedIn: arrived.length,
    expectedPeople: eligible.reduce((sum, guest) => sum + guest.confirmedGuests, 0), arrivedPeople: arrived.reduce((sum, guest) => sum + guest.confirmedGuests, 0),
    byOwner: arrived.filter((guest) => guest.checkedInVia === "owner").length, byUsher: arrived.filter((guest) => guest.checkedInVia === "pin").length };
  return { event: { id: String(event._id), title: event.shared.title, type: event.type }, pinEnabled: Boolean(event.checkInPinHash), pinUpdatedAt: event.checkInPinUpdatedAt || null, guests, totals, staffMode: featureAccess(event, "staffCheckIn").available };
}
async function ownerChange(accountId, id, guestId, action) {
  const event = await ownerEvent(accountId, id);
  if (!mongoose.isValidObjectId(guestId)) throw fail(404, "Guest not found.");
  return changeEntry(guestId, event._id, "owner", action);
}
async function setPin(accountId, id, pin) {
  const event = await ownerEvent(accountId, id);
  if (pin !== null && (typeof pin !== "string" || !/^\d{4,8}$/.test(pin))) throw fail(400, "Use a 4 to 8 digit PIN.");
  // A new PIN version invalidates every usher token issued for the previous one.
  if (pin === null) { event.checkInPinHash = undefined; event.checkInPinUpdatedAt = undefined; }
  else { event.checkInPinHash = await bcrypt.hash(pin, 10); event.checkInPinUpdatedAt = new Date(); }
  await EventWorkspace.updateOne({ _id: event._id }, pin === null ? { $unset: { checkInPinHash: 1, checkInPinUpdatedAt: 1 } }
    : { $set: { checkInPinHash: event.checkInPinHash, checkInPinUpdatedAt: event.checkInPinUpdatedAt } });
  return { pinEnabled: pin !== null, pinUpdatedAt: event.checkInPinUpdatedAt || null };
}

module.exports = { ensureCheckInToken, preview, access, accessByEvent, scanCheckIn, staffSearch, staffChange, ownerSummary, ownerChange, setPin, ACCESS_TYPE };
