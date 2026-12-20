// CSV guest import and export for event workspaces. Parsing and validation run
// here, not only in the browser, so capacity, duplicates and ownership are
// enforced for every client. Accepts the universal template and the original
// wedding bulk-import format (with or without its header row).
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const WorkspaceInvitation = require("../models/WorkspaceInvitation");
const EventWorkspace = require("../models/EventWorkspace");
const { ensureIndexes } = require("../utils/ensureIndexes");
const { attachEntitlement, entitlementOf } = require("../utils/workspaceFeatures");
const { guestLimit, planFor } = require("../utils/eventPlans");
const inv = require("./workspaceInvitations");

const MAX_BYTES = 512 * 1024;
const MAX_ROWS = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail = inv.fail;

// Header names are matched loosely ("Party size", "party_size", "PARTY SIZE").
const ALIASES = {
  guestName: ["name", "guestname", "fullname", "guest", "invitee", "attendee"],
  phoneNumber: ["phone", "phonenumber", "whatsapp", "whatsappnumber", "mobile", "mobilenumber", "telephone"],
  email: ["email", "emailaddress"],
  category: ["category", "guestcategory", "guesttype"],
  group: ["group", "guestgroup", "sendergroup", "hostgroup", "host", "side", "invitedby", "team"],
  allowedGuests: ["partysize", "allowedguests", "seats", "people", "allowance", "admits", "guests"],
  greeting: ["greeting", "personalizedgreeting", "personalisedgreeting", "salutation"],
  customMessage: ["message", "personalizedcustommessage", "personalisedcustommessage", "custommessage", "personalmessage", "note"],
};
const HEADER_OF = new Map(Object.entries(ALIASES).flatMap(([field, names]) => names.map(name => [name, field])));
const headerKey = value => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
// The original wedding import: Guest Name, Category, Allowed Guests, Greeting, Message, Phone, Sender Group.
const LEGACY_ORDER = ["guestName", "category", "allowedGuests", "greeting", "customMessage", "phoneNumber", "group"];
const LEGACY_GROUPS = { bride: "Bride's side", groom: "Groom's side", both: "Both sides", general: "" };
const CATEGORY_ALIASES = { vip: "VIP", vips: "VIP", family: "Family", families: "Family", relative: "Family", relatives: "Family", friend: "Friend", friends: "Friend",
  colleague: "Colleague", colleagues: "Colleague", coworker: "Colleague", coworkers: "Colleague", guest: "Guest", guests: "Guest", "": "Guest" };

// RFC 4180 records: quoted fields may hold commas, quotes ("") and line breaks.
function parseCsv(source) {
  const text = source.replace(/^﻿/, "");
  const first = text.split(/\r?\n/, 1)[0] || "";
  const count = ch => first.split(ch).length - 1;
  const delimiter = [";", "\t"].find(ch => count(ch) > count(",")) || ",";
  const records = [];
  let field = "", record = [], quoted = false, line = 1, start = 1;
  for (let index = 0; index < text.length; index++) {
    const ch = text[index];
    if (quoted) {
      if (ch === "\"" && text[index + 1] === "\"") { field += "\""; index++; }
      else if (ch === "\"") quoted = false;
      else { if (ch === "\n") line++; field += ch; }
    } else if (ch === "\"" && !field.trim()) { field = ""; quoted = true; }
    else if (ch === delimiter) { record.push(field.trim()); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[index + 1] === "\n") index++;
      record.push(field.trim()); records.push({ line: start, cells: record }); record = []; field = ""; line++; start = line;
    } else field += ch;
  }
  if (field || record.length) { record.push(field.trim()); records.push({ line: start, cells: record }); }
  return records.filter(item => item.cells.some(cell => cell !== ""));
}

function readFile(input) {
  if (typeof input?.csv !== "string" || !input.csv.trim()) throw fail(400, "Choose a CSV file with at least one guest.");
  if (Buffer.byteLength(input.csv, "utf8") > MAX_BYTES) throw fail(413, "This file is too large. Import up to 500 guests at a time.");
  const records = parseCsv(input.csv);
  if (!records.length) throw fail(400, "This file has no guest rows.");
  const firstCells = records[0].cells.map(headerKey);
  // Values such as "Guest" or "Family" also appear in data rows, so a header
  // needs two known column names (or a lone Name column).
  const known = firstCells.filter(cell => HEADER_OF.has(cell));
  const hasHeader = known.length >= 2 || (known.length === 1 && ["name", "guestname", "fullname"].includes(known[0]));
  let columns, ignored = [], format = "universal";
  if (hasHeader) {
    columns = firstCells.map(cell => HEADER_OF.get(cell) || null);
    // The first matching column wins when a sheet repeats a field.
    columns = columns.map((field, index) => (field && columns.indexOf(field) === index ? field : null));
    ignored = records[0].cells.filter((_, index) => !columns[index] && records[0].cells[index]);
    if (!columns.includes("guestName")) throw Object.assign(fail(400, "Add a Name column. Download the template to see the expected columns."), { code: "MISSING_NAME_COLUMN" });
    if (firstCells.includes("guestname") && firstCells.includes("personalizedgreeting")) format = "wedding";
  } else { columns = LEGACY_ORDER; format = "wedding"; }
  const rows = records.slice(hasHeader ? 1 : 0);
  if (rows.length > MAX_ROWS) throw fail(413, `This file has ${rows.length} guest rows. Import up to ${MAX_ROWS} at a time.`);
  if (!rows.length) throw fail(400, "This file has a header but no guest rows.");
  return { format, ignored, recognized: [...new Set(columns.filter(Boolean))], rows: rows.map(({ line, cells }) => ({ line, raw: Object.fromEntries(columns.map((field, index) => [field, cells[index] || ""]).filter(([field]) => field)) })) };
}

// One row to guest values, with blocking issues and non-blocking warnings.
function validateRow({ line, raw }) {
  const issues = [], warnings = [];
  const guestName = (raw.guestName || "").replace(/\s+/g, " ").trim();
  if (!guestName) issues.push("Name is missing.");
  else if (guestName.length > 160) issues.push("Name is longer than 160 characters.");
  let allowedGuests = 1;
  if ((raw.allowedGuests || "").trim()) {
    allowedGuests = Number(raw.allowedGuests.trim());
    if (!Number.isInteger(allowedGuests) || allowedGuests < 1 || allowedGuests > 10) { issues.push("Party size must be a whole number from 1 to 10."); allowedGuests = 0; }
  }
  const rawCategory = (raw.category || "").trim();
  const category = inv.GUEST_CATEGORIES.find(item => item.toLowerCase() === rawCategory.toLowerCase()) || CATEGORY_ALIASES[rawCategory.toLowerCase().replace(/[^a-z]/g, "")];
  if (!category) warnings.push(`Category “${rawCategory.slice(0, 40)}” is not one of VIP, Family, Friend, Colleague or Guest, so it will be saved as Guest.`);
  let phoneNumber = "", email = "";
  try { phoneNumber = inv.normalizePhone(raw.phoneNumber || ""); } catch { issues.push("Phone number looks invalid. Use digits with an optional country code."); }
  try { email = inv.normalizeEmail(raw.email || ""); } catch { issues.push("Email address looks invalid."); }
  const rawGroup = (raw.group || "").trim();
  const group = Object.prototype.hasOwnProperty.call(LEGACY_GROUPS, rawGroup.toLowerCase()) ? LEGACY_GROUPS[rawGroup.toLowerCase()] : rawGroup;
  if (group.length > 60) issues.push("Group is longer than 60 characters.");
  // The wedding importer allowed "{name}" in greetings.
  const greeting = (raw.greeting || "").replace(/\{name\}/gi, guestName).trim();
  if (greeting.length > 160) issues.push("Greeting is longer than 160 characters.");
  const customMessage = (raw.customMessage || "").trim();
  if (customMessage.length > 1000) issues.push("Message is longer than 1000 characters.");
  return { row: line, guestName, allowedGuests, category: category || "Guest", phoneNumber, email, group, greeting, customMessage, issues, warnings };
}

const nameKey = name => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// Flags rows already on the list (or repeated in the file) and checks capacity.
function analyse(file, existing, plan) {
  const byEmail = new Map(), byName = new Map(), byPhone = new Map();
  const remember = (guest, label) => {
    if (guest.email) byEmail.set(guest.email, label);
    if (guest.phoneNumber && !byPhone.has(guest.phoneNumber)) byPhone.set(guest.phoneNumber, guest.guestName);
    const key = nameKey(guest.guestName);
    byName.set(key, [...(byName.get(key) || []), { phone: guest.phoneNumber || "", email: guest.email || "", label }]);
  };
  existing.forEach(guest => remember(guest, "Already on your guest list."));
  const rows = file.rows.map(validateRow).map(row => {
    if (row.issues.length) return { ...row, status: "invalid" };
    const sameName = byName.get(nameKey(row.guestName)) || [];
    const match = (row.email && byEmail.get(row.email))
      || sameName.find(other => (row.phoneNumber && other.phone === row.phoneNumber) || (row.email && other.email === row.email) || (!other.phone && !other.email) || (!row.phoneNumber && !row.email))?.label;
    if (match) return { ...row, status: "duplicate", issues: [match] };
    if (row.phoneNumber && byPhone.has(row.phoneNumber)) row.warnings.push(`Shares a phone number with ${byPhone.get(row.phoneNumber)}.`);
    remember(row, `Repeats row ${row.row} of this file.`);
    return { ...row, status: "ready" };
  });
  const ready = rows.filter(row => row.status === "ready");
  const existingPeople = existing.reduce((sum, guest) => sum + guest.allowedGuests, 0);
  const people = ready.reduce((sum, row) => sum + row.allowedGuests, 0);
  return { format: file.format, columns: { recognized: file.recognized, ignored: file.ignored }, rows,
    summary: { rows: rows.length, ready: ready.length, invalid: rows.filter(row => row.status === "invalid").length, duplicate: rows.filter(row => row.status === "duplicate").length,
      people, existingPeople, totalPeople: existingPeople + people, limit: plan.limit, remaining: Math.max(0, plan.limit - existingPeople),
      over: Math.max(0, existingPeople + people - plan.limit), fits: existingPeople + people <= plan.limit, plan: plan.label } };
}
const planOf = event => {
  const tier = entitlementOf(event)?.tier;
  return { tier, limit: guestLimit(tier), label: planFor(tier)?.label || null };
};
const activeGuests = (id, session) => WorkspaceInvitation.find({ workspaceId: id, revokedAt: null }).select("guestName phoneNumber email allowedGuests").session(session || null).lean();

async function importGuests(accountId, id, input) {
  inv.only(input, ["csv", "dryRun", "importKey"]);
  const event = await inv.ready(accountId, id);
  const file = readFile(input);
  if (input.dryRun !== false) return analyse(file, await activeGuests(id), planOf(event));
  if (typeof input.importKey !== "string" || !UUID.test(input.importKey)) throw fail(400, "A valid import key is required.");
  const prefix = `import:${input.importKey.toLowerCase()}:`;
  await ensureIndexes(WorkspaceInvitation);
  // A retried or double-submitted import returns its first result instead of adding guests twice.
  const replay = async () => {
    const imported = await WorkspaceInvitation.countDocuments({ workspaceId: id, creationKey: { $regex: `^${prefix}` } });
    return imported ? { replayed: true, imported, rejected: [] } : null;
  };
  const earlier = await replay();
  if (earlier) return earlier;
  try {
    return await mongoose.connection.transaction(async session => {
      // Lock the event, then count: concurrent imports and additions contend here.
      await EventWorkspace.updateOne({ _id: event._id }, { $inc: { guestWriteRevision: 1 } }, { session });
      await attachEntitlement(event, session);
      const plan = planOf(event);
      const result = analyse(file, await activeGuests(id, session), plan);
      if (!result.summary.ready) throw Object.assign(fail(400, "Nothing to import. Every row has a problem or is already on your guest list."), { code: "NOTHING_TO_IMPORT" });
      if (!result.summary.fits) {
        const total = result.summary.existingPeople + result.summary.people;
        throw Object.assign(fail(409, `${inv.limitMessage(plan.tier, plan.limit, total)} This import adds ${result.summary.people} people and ${result.summary.remaining} places are left.`), { code: "GUEST_LIMIT_REACHED" });
      }
      const ready = result.rows.filter(row => row.status === "ready");
      await WorkspaceInvitation.insertMany(ready.map(row => {
        const values = { guestName: row.guestName, allowedGuests: row.allowedGuests, category: row.category, phoneNumber: row.phoneNumber, email: row.email, group: row.group };
        return { ...values, workspaceId: id, userId: accountId, source: "import", greeting: row.greeting || inv.DEFAULT_GREETING, customMessage: row.customMessage || inv.DEFAULT_NOTE,
          slug: crypto.randomBytes(24).toString("hex"), creationKey: `${prefix}${row.row}`, creationFingerprint: crypto.createHash("sha256").update(JSON.stringify(values)).digest("hex") };
      }), { session, ordered: true });
      return { replayed: false, imported: ready.length, people: result.summary.people, rejected: result.rows.filter(row => row.status !== "ready").map(({ row, guestName, status, issues }) => ({ row, guestName, status, issues })) };
    }, inv.TRANSACTION);
  } catch (error) {
    if (error.code === 11000) { const again = await replay(); if (again) return again; }
    throw error;
  }
}

// Spreadsheet apps run cells that start with these characters as formulas, also
// after leading spaces and in their full-width forms (OWASP CSV injection).
const FORMULA_START = /^[\s\u00a0\u3000]*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r\n]/;
const cell = value => {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, "\"\"")}"` : safe;
};
const TEMPLATE_HEADER = ["Name", "Phone", "Email", "Category", "Group", "Party size", "Greeting", "Message"];
function template(type) {
  const sample = type === "wedding"
    ? [["Chidera Okonkwo", "08012345678", "chidera@example.com", "Friend", "Bride's side", 2, "Dear Chidera,", "We can't wait to celebrate with you."], ["The Adeyemi Family", "", "", "Family", "Groom's side", 4, "", ""]]
    : type === "conference" || type === "seminar" || type === "corporate"
      ? [["Amaka Eze", "08012345678", "amaka@example.com", "VIP", "Speakers", 1, "Dear Amaka,", "Thank you for joining our speaker line-up."], ["Tunde Bello", "", "tunde@example.com", "Colleague", "Attendees", 1, "", ""]]
      : [["Chidera Okonkwo", "08012345678", "chidera@example.com", "Friend", "Close friends", 2, "Dear Chidera,", "It would mean a lot to have you there."], ["The Adeyemi Family", "", "", "Family", "Family", 4, "", ""]];
  return `﻿${[TEMPLATE_HEADER, ...sample].map(row => row.map(cell).join(",")).join("\r\n")}\r\n`;
}
async function templateFile(accountId, id) {
  const event = await inv.ready(accountId, id);
  return template(event.type);
}
async function exportGuests(accountId, id, origin) {
  await inv.ready(accountId, id);
  const [guests, responses] = await Promise.all([WorkspaceInvitation.find({ workspaceId: id, userId: accountId, revokedAt: null }).sort({ createdAt: 1, _id: 1 }).lean(), inv.currentResponses(id)]);
  const byId = new Map(responses.map(response => [String(response.invitationId), response]));
  // Links point at the configured site in production; the request origin is only
  // used locally (the QA harness and dev servers run on varying ports).
  const configured = (process.env.CLIENT_URL || process.env.FRONTEND_URL || "").split(",")[0].trim().replace(/\/+$/, "");
  const requested = /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(origin || "") ? origin : "";
  const base = process.env.NODE_ENV === "production" && configured ? configured : requested || configured;
  const header = [...TEMPLATE_HEADER, "Source", "Invitation link", "RSVP status", "Attending people", "Responder name", "Responder phone", "Responder email", "Response message", "Responded at", "Checked in"];
  const rows = guests.map(guest => {
    const response = byId.get(String(guest._id));
    return [guest.guestName, guest.phoneNumber, guest.email, guest.category, guest.group, guest.allowedGuests, inv.personal(guest.greeting, inv.DEFAULT_GREETING), inv.personal(guest.customMessage, inv.DEFAULT_NOTE),
      guest.source || "manual", `${base}/event-invite/${guest.slug}`, !response ? "Awaiting reply" : response.attending === "Yes" ? "Attending" : "Declined", response?.attending === "Yes" ? response.numberOfGuests : 0,
      response?.guestName, response?.phone, response?.guestEmail, response?.message, response ? new Date(response.updatedAt).toISOString() : "", guest.checkedIn ? "Yes" : "No"];
  });
  return `﻿${[header, ...rows].map(row => row.map(cell).join(",")).join("\r\n")}\r\n`;
}
module.exports = { parseCsv, readFile, validateRow, analyse, importGuests, exportGuests, templateFile, template, MAX_ROWS, csvCell: cell };
