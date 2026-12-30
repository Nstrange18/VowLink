// Server-side checks for the original wedding's bulk guest import (December 2026), the same
// rules as the event CSV import (services/workspaceGuestImport.js): every row is validated,
// rows already on the guest list or repeated in the batch are flagged and skipped, and the
// plan's capacity is checked. The browser keeps parsing the wedding CSV exactly as before,
// so existing spreadsheets still work; the server is now the authority.
const MAX_ROWS = 500;
const GROUPS = ["bride", "groom", "both", "general"];
const nameKey = (name) => String(name || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const text = (value) => (value === undefined || value === null ? "" : String(value));

function validateGuest(raw, index, { cleanPhone, normalizeCategory, defaultGreeting, defaultCustomMessage }) {
  const issues = [], warnings = [];
  const value = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const guestName = text(value.guestName).replace(/\s+/g, " ").trim();
  if (!guestName) issues.push("Name is missing.");
  else if (guestName.length > 160) issues.push("Name is longer than 160 characters.");
  let allowedGuests = 1;
  const party = text(value.allowedGuests).trim();
  if (party) {
    allowedGuests = Number(party);
    if (!Number.isInteger(allowedGuests) || allowedGuests < 1 || allowedGuests > 10) { issues.push("Party size must be a whole number from 1 to 10."); allowedGuests = 0; }
  }
  const rawCategory = text(value.rawCategory ?? value.category).trim();
  const category = normalizeCategory(value.category);
  if (rawCategory && category === "Guest" && rawCategory.toLowerCase() !== "guest") warnings.push(`Category “${rawCategory.slice(0, 40)}” is not one of VIP, Family, Friend, Colleague or Guest, so it will be saved as Guest.`);
  const rawPhone = text(value.phoneNumber || value.phone || value.whatsappPhone).trim();
  const phoneNumber = cleanPhone(rawPhone);
  if (rawPhone && !/^\d{7,15}$/.test(phoneNumber)) issues.push("Phone number looks invalid. Use digits with an optional country code.");
  const group = text(value.senderGroup).trim().toLowerCase();
  const senderGroup = GROUPS.includes(group) ? group : "general";
  if (group && !GROUPS.includes(group)) warnings.push(`Invited by “${group.slice(0, 30)}” is not bride, groom, both or general, so it will be saved as general.`);
  const greeting = (text(value.greeting).trim() || text(defaultGreeting).replace(/\{name\}/gi, guestName) || `Dear ${guestName},`).replace(/\{name\}/gi, guestName).trim();
  if (greeting.length > 160) issues.push("Greeting is longer than 160 characters.");
  // The original importer shortened long messages to 170 characters; it still does, and says so.
  let customMessage = text(value.customMessage).trim() || text(defaultCustomMessage).trim() || "We request the pleasure of your company on our wedding day.";
  if (customMessage.length > 170) { customMessage = customMessage.slice(0, 170); warnings.push("Message shortened to 170 characters."); }
  return { row: index + 1, guestName, allowedGuests, category, phoneNumber, senderGroup, greeting, customMessage, issues, warnings };
}

// existing: the couple's current invitations ({ guestName, phoneNumber, allowedGuests }).
function analyseLegacy(guests, existing, options) {
  if (!Array.isArray(guests) || guests.length === 0) throw Object.assign(new Error("Add at least one guest."), { status: 400 });
  if (guests.length > MAX_ROWS) throw Object.assign(new Error(`Import up to ${MAX_ROWS} guests at a time.`), { status: 400 });
  const byName = new Map(), byPhone = new Map();
  const remember = (guest, label) => {
    if (guest.phoneNumber && !byPhone.has(guest.phoneNumber)) byPhone.set(guest.phoneNumber, guest.guestName);
    const key = nameKey(guest.guestName);
    byName.set(key, [...(byName.get(key) || []), { phone: guest.phoneNumber || "", label }]);
  };
  existing.forEach((guest) => remember(guest, "Already on your guest list."));
  const rows = guests.map((raw, index) => validateGuest(raw, index, options)).map((row) => {
    if (row.issues.length) return { ...row, status: "invalid" };
    const match = (byName.get(nameKey(row.guestName)) || []).find((other) => (row.phoneNumber && other.phone === row.phoneNumber) || !other.phone || !row.phoneNumber)?.label;
    if (match) return { ...row, status: "duplicate", issues: [match] };
    if (row.phoneNumber && byPhone.has(row.phoneNumber)) row.warnings.push(`Shares a phone number with ${byPhone.get(row.phoneNumber)}.`);
    remember(row, `Repeats row ${row.row} of this import.`);
    return { ...row, status: "ready" };
  });
  const ready = rows.filter((row) => row.status === "ready");
  return { rows, ready, summary: { rows: rows.length, ready: ready.length, invalid: rows.filter((row) => row.status === "invalid").length,
    duplicate: rows.filter((row) => row.status === "duplicate").length, people: ready.reduce((sum, row) => sum + row.allowedGuests, 0) } };
}

module.exports = { analyseLegacy, validateGuest, nameKey, MAX_ROWS };
