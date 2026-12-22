const mongoose = require("mongoose");
const WorkspaceTable = require("../models/WorkspaceTable");
const WorkspaceInvitation = require("../models/WorkspaceInvitation");
const RSVP = require("../models/RSVP");
const { currentSort } = require("../utils/rsvpState");
const { requireFeature } = require("../utils/workspaceFeatures");

// Event seating chart. Gated like the legacy Pro seating tool; works the same
// for Weddings and Birthdays and carries no wedding-only fields.
const fail = (status, message) => Object.assign(new Error(message), { status });
const MAX_TABLES = 100;
const ready = (accountId, id) => require("./workspaceInvitations").ready(accountId, id);
async function seatingEvent(accountId, id) {
  const event = await ready(accountId, id);
  requireFeature(event, "seating");
  return event;
}
function tableInput(input, editing) {
  const allowed = ["name", "shape", "capacity", ...(editing ? ["revision"] : [])];
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some((key) => !allowed.includes(key))) throw fail(400, "Unexpected request fields.");
  if (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 80) throw fail(400, "Give the table a name of up to 80 characters.");
  if (!["circle", "rectangle"].includes(input.shape)) throw fail(400, "Choose a round or long table.");
  if (!Number.isInteger(input.capacity) || input.capacity < 2 || input.capacity > 20) throw fail(400, "Table capacity must be between 2 and 20 seats.");
  if (editing && (!Number.isSafeInteger(input.revision) || input.revision < 0)) throw fail(400, "A valid revision is required.");
  return { name: input.name.trim(), shape: input.shape, capacity: input.capacity };
}
// Seats an invitation needs: its confirmed party, or its full allowance while
// awaiting a reply. Declined invitations need none.
const seatsNeeded = (guest, response) => response?.attending === "No" ? 0 : response?.attending === "Yes" ? response.numberOfGuests : guest.allowedGuests;
async function guestState(workspaceId, session) {
  const guests = await WorkspaceInvitation.find({ workspaceId, revokedAt: null }).select("guestName allowedGuests category").session(session || null).lean();
  const responses = await RSVP.find({ workspaceId }).sort(currentSort).session(session || null).lean();
  const current = new Map();
  for (const response of responses) if (!current.has(String(response.invitationId))) current.set(String(response.invitationId), response);
  return new Map(guests.map((guest) => {
    const response = current.get(String(guest._id));
    return [String(guest._id), { id: String(guest._id), guestName: guest.guestName, category: guest.category, response: response?.attending || null, seats: seatsNeeded(guest, response) }];
  }));
}
const used = (table, guests) => table.guestIds.reduce((sum, id) => sum + (guests.get(String(id))?.seats || 0), 0);
function tableView(table, guests) {
  const seated = table.guestIds.map((id) => guests.get(String(id))).filter(Boolean);
  return { id: String(table._id), name: table.name, shape: table.shape, capacity: table.capacity, revision: table.__v || 0, seatsUsed: used(table, guests), guests: seated };
}
async function listSeating(accountId, id) {
  await seatingEvent(accountId, id);
  const [tables, guests] = await Promise.all([WorkspaceTable.find({ workspaceId: id }).sort({ createdAt: 1, _id: 1 }), guestState(id)]);
  const seated = new Set(tables.flatMap((table) => table.guestIds.map(String)));
  return { tables: tables.map((table) => tableView(table, guests)), unassigned: [...guests.values()].filter((guest) => !seated.has(guest.id)) };
}
async function createTable(accountId, id, input) {
  const values = tableInput(input, false);
  await seatingEvent(accountId, id);
  if (await WorkspaceTable.countDocuments({ workspaceId: id }) >= MAX_TABLES) throw fail(409, `An event can have up to ${MAX_TABLES} tables.`);
  await WorkspaceTable.create({ ...values, workspaceId: id, userId: accountId });
  return listSeating(accountId, id);
}
async function updateTable(accountId, id, tableId, input) {
  const values = tableInput(input, true);
  await seatingEvent(accountId, id);
  if (!mongoose.isValidObjectId(tableId)) throw fail(404, "Table not found.");
  const table = await WorkspaceTable.findOne({ _id: tableId, workspaceId: id, userId: accountId });
  if (!table) throw fail(404, "Table not found.");
  if ((table.__v || 0) !== input.revision) throw fail(409, "This table changed in another tab. Reload before saving.");
  if (used(table, await guestState(id)) > values.capacity) throw fail(409, "Move some guests off this table before reducing its seats.");
  Object.assign(table, values);
  try { await table.save(); } catch (error) { if (error.name === "VersionError") throw fail(409, "This table changed in another tab. Reload before saving."); throw error; }
  return listSeating(accountId, id);
}
async function deleteTable(accountId, id, tableId) {
  await seatingEvent(accountId, id);
  if (!mongoose.isValidObjectId(tableId) || !(await WorkspaceTable.deleteOne({ _id: tableId, workspaceId: id, userId: accountId })).deletedCount) throw fail(404, "Table not found.");
  return listSeating(accountId, id);
}
// Moves an invitation to a table (or off every table when tableId is null).
// One transaction: an invitation sits at one table and capacity is rechecked
// against concurrent assignments, which conflict on the same table document.
async function assignGuest(accountId, id, guestId, tableId) {
  await seatingEvent(accountId, id);
  if (!mongoose.isValidObjectId(guestId) || (tableId !== null && !mongoose.isValidObjectId(tableId))) throw fail(404, "Guest or table not found.");
  await mongoose.connection.transaction(async (session) => {
    const guests = await guestState(id, session);
    const guest = guests.get(String(guestId));
    if (!guest) throw fail(404, "Guest not found.");
    await WorkspaceTable.updateMany({ workspaceId: id, guestIds: guestId, _id: { $ne: tableId } }, { $pull: { guestIds: guestId }, $inc: { __v: 1 } }, { session });
    if (tableId === null) return;
    const table = await WorkspaceTable.findOne({ _id: tableId, workspaceId: id, userId: accountId }).session(session);
    if (!table) throw fail(404, "Table not found.");
    if (table.guestIds.some((entry) => String(entry) === String(guestId))) return;
    if (guest.response === "No") throw fail(409, `${guest.guestName} declined, so they do not need a seat.`);
    if (used(table, guests) + guest.seats > table.capacity) throw fail(409, `${table.name} does not have ${guest.seats} free seat${guest.seats === 1 ? "" : "s"}.`);
    await WorkspaceTable.updateOne({ _id: table._id }, { $push: { guestIds: guestId }, $inc: { __v: 1 } }, { session });
  }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, readPreference: "primary" });
  return listSeating(accountId, id);
}
// For event-day check-in screens.
async function tableNames(workspaceId, guestIds) {
  const tables = await WorkspaceTable.find({ workspaceId, guestIds: { $in: guestIds } }).select("name guestIds").lean();
  const names = new Map();
  for (const table of tables) for (const guestId of table.guestIds) names.set(String(guestId), table.name);
  return names;
}
module.exports = { listSeating, createTable, updateTable, deleteTable, assignGuest, tableNames, seatsNeeded };
