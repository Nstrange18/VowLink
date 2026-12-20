const crypto = require("node:crypto");
const mongoose = require("mongoose");
const WorkspaceInvitation = require("../models/WorkspaceInvitation");
const lifecycleRules = require("../utils/eventLifecycle");
const EventWorkspace = require("../models/EventWorkspace");
const RSVP = require("../models/RSVP");
const User = require("../models/User");
const { editableEvent, workspacePublic } = require("./eventSetup");
const { runRsvpTransaction } = require("../utils/rsvpTransactions");
const { currentSort } = require("../utils/rsvpState");
const { ensureIndexes } = require("../utils/ensureIndexes");
const { invitationsEnabled, GUEST_THEMES, INVITATION_TEMPLATES, INVITATION_FONTS, INVITATION_LAYOUTS, INVITATION_IMAGERY, INVITATION_TONES, INVITATION_MOODS, INVITATION_PHOTO_PLACEMENTS, INVITATION_OPENINGS, INVITATION_ARTWORK, INVITATION_FOOTERS, suggestedOpening } = require("../utils/eventInvitationContracts");
const { featureMap, featureAccess, attachEntitlement, entitlementOf } = require("../utils/workspaceFeatures");
const { detailKey } = require("../utils/eventContracts");
const { planFor, guestLimit, PREPARATION_GUEST_LIMIT } = require("../utils/eventPlans");
const TRANSACTION = { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, readPreference: "primary" };
// Owner-visible plan summary. null tier = unpaid (free preparation).
// People admitted across active invitations (party sizes), the unit plan limits count.
async function admittedPeople(workspaceId, session, excludeGuestId) {
  const match = { workspaceId: new mongoose.Types.ObjectId(String(workspaceId)), revokedAt: null };
  if (excludeGuestId) match._id = { $ne: new mongoose.Types.ObjectId(String(excludeGuestId)) };
  const [total] = await WorkspaceInvitation.aggregate([{ $match: match }, { $group: { _id: null, people: { $sum: "$allowedGuests" } } }]).session(session || null);
  return total?.people || 0;
}
const limitMessage = (tier, limit, people) => tier
  ? `This event's ${planFor(tier).label} plan includes up to ${limit} guests (people, including party sizes). This change would make ${people}. Upgrade the plan or reduce party sizes.`
  : `Unpaid events can prepare up to ${limit} guests (people, including party sizes). This change would make ${people}.`;
function planSummary(event) {
  const entitlement = entitlementOf(event);
  const plan = planFor(entitlement?.tier);
  return plan ? { tier: entitlement.tier, ...plan, activatedAt: entitlement.activatedAt } : null;
}
// Guests see the design, never the registration configuration or capacity.
// Music is shown only while the event's plan includes it (Plus and Pro).
const publicSettings = (config, event) => {
  const { registration, ...rest } = config;
  if (rest.music && !(event && featureAccess(event, "music").available)) rest.music = null;
  return rest;
};
const fail = (status, message) => Object.assign(new Error(message), { status });
const only = (body, allowed) => {
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => !allowed.includes(key))) throw fail(400, "Unexpected request fields.");
};
function text(value, name, maximum, required = true) {
  if (value === undefined && !required) return "";
  if (typeof value !== "string" || value.trim().length > maximum || (required && !value.trim())) throw fail(400, `Check ${name}.`);
  return value.trim();
}
function revision(value) { if (!Number.isSafeInteger(value) || value < 0) throw fail(400, "A valid revision is required."); }
async function ready(accountId, id) {
  const event = await editableEvent(accountId, id);
  if (event.setupState !== "ready") throw fail(409, "Complete event setup first.");
  return attachEntitlement(event);
}
// shared.rsvpDeadline is the sole deadline authority; design/publication fields
// belong to invitationSettings. Setup edits must preserve an omitted deadline.
const DESIGN_DEFAULTS = { font: "classic", layout: "centered", imagery: "motif", tone: "light", mood: null, showDescription: true, photoPlacement: "banner" };
const settings = event => {
  const saved = event.invitationSettings?.toObject() || {};
  const registration = saved.registration ? { enabled: Boolean(saved.registration.enabled), slug: saved.registration.slug || null, maxPeople: saved.registration.maxPeople ?? null, partyMax: saved.registration.partyMax || 1 } : { enabled: false, slug: null, maxPeople: null, partyMax: 1 };
  // The storage id never leaves the server.
  const photo = saved.photo?.url ? { url: saved.photo.url, updatedAt: saved.photo.updatedAt } : null;
  const music = saved.music?.url ? { source: saved.music.source, url: saved.music.url, title: saved.music.title || "", loop: saved.music.loop !== false } : null;
  // A live invitation never gains an opening its organizer did not choose; a
  // draft starts on the one suggested for its event type.
  const opening = saved.opening || (saved.published ? "direct" : suggestedOpening(event.type));
  // Likewise its artwork: anything published before the refresh keeps the classic look.
  const artwork = saved.artwork || (saved.published || event.firstPublishedAt ? "classic" : "refreshed");
  // The footer: new invitations show it; anything published before it existed stays without it.
  const footer = saved.footer || (saved.published || event.firstPublishedAt ? "hidden" : "shown");
  return { template: "minimalist", accent: "#96702e", message: "You are warmly invited to celebrate with us.", published: false, ...DESIGN_DEFAULTS, ...saved, guestTheme: saved.guestTheme || null, opening, artwork, footer, photo, music, registration, rsvpDeadline: event.shared?.rsvpDeadline || null };
};
// Stored when the organizer leaves them blank (the legacy schema requires both).
// Never shown as a personal greeting or note.
const DEFAULT_GREETING = "You’re invited", DEFAULT_NOTE = "Celebrate with us.";
const personal = (value, fallback) => (value && value !== fallback ? value : "");
const guestPublic = guest => ({ id: String(guest._id), guestName: guest.guestName, allowedGuests: guest.allowedGuests, category: guest.category, revision: guest.__v || 0, token: guest.slug,
  email: guest.email || "", group: guest.group || "", greeting: personal(guest.greeting, DEFAULT_GREETING), customMessage: personal(guest.customMessage, DEFAULT_NOTE), source: guest.source || "manual",
  phoneNumber: guest.phoneNumber || "", whatsapp: { invitationAt: guest.whatsappShares?.invitationAt || null, reminderAt: guest.whatsappShares?.reminderAt || null } });
// Same normalization as legacy manual WhatsApp sharing: local 0XXXXXXXXXX
// numbers become 234XXXXXXXXXX; otherwise international digits only.
function normalizePhone(value) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") throw fail(400, "Check the WhatsApp number.");
  const raw = value.trim();
  let digits = raw.replace(/[\s+\-()]/g, "");
  if (raw.startsWith("00")) digits = digits.replace(/^00/, "");
  if (/^0\d{10}$/.test(digits)) digits = `234${digits.slice(1)}`;
  if (!/^\d{7,15}$/.test(digits)) throw fail(400, "Check the WhatsApp number. Use digits with an optional country code.");
  return digits;
}
async function currentResponses(workspaceId, session) {
  const responses = await RSVP.find({ workspaceId }).sort(currentSort).session(session || null).lean();
  const seen = new Set();
  return responses.filter(response => { const id = String(response.invitationId); if (seen.has(id)) return false; seen.add(id); return true; });
}
async function dashboard(accountId, id) {
  const event = await ready(accountId, id);
  const guests = await WorkspaceInvitation.find({ workspaceId: id, userId: accountId, revokedAt: null }).lean();
  const active = new Set(guests.map(guest => String(guest._id)));
  const responses = (await currentResponses(id)).filter(response => active.has(String(response.invitationId)));
  const checkedIn = guests.filter(guest => guest.checkedIn);
  const attendingById = new Map(responses.filter(response => response.attending === "Yes").map(response => [String(response.invitationId), response.numberOfGuests]));
  return { event: workspacePublic(event), settings: settings(event), suggestedOpening: suggestedOpening(event.type), publicationEnabled: invitationsEnabled(), features: featureMap(event),
    plan: planSummary(event), guestLimit: guestLimit(entitlementOf(event)?.tier), counts: {
    checkedIn: checkedIn.length, checkedInPeople: checkedIn.reduce((sum, guest) => sum + (attendingById.get(String(guest._id)) || 0), 0),
    invitations: guests.length, invited: guests.reduce((sum, guest) => sum + guest.allowedGuests, 0),
    accepted: responses.filter(response => response.attending === "Yes").length,
    declined: responses.filter(response => response.attending === "No").length,
    awaiting: guests.length - responses.length,
    attending: responses.filter(response => response.attending === "Yes").reduce((sum, response) => sum + response.numberOfGuests, 0),
  } };
}
async function listGuests(accountId, id, page = "1") {
  await ready(accountId, id);
  if (!/^\d+$/.test(String(page)) || Number(page) < 1 || Number(page) > 100000) throw fail(400, "Invalid page.");
  const query = { workspaceId: id, userId: accountId, revokedAt: null };
  const [guests, total, responses] = await Promise.all([WorkspaceInvitation.find(query).sort({ createdAt: -1, _id: -1 }).skip((Number(page) - 1) * 25).limit(25), WorkspaceInvitation.countDocuments(query), currentResponses(id)]);
  const byId = new Map(responses.map(response => [String(response.invitationId), response]));
  return { guests: guests.map(guest => ({ ...guestPublic(guest), response: byId.get(String(guest._id)) ? { attending: byId.get(String(guest._id)).attending, numberOfGuests: byId.get(String(guest._id)).numberOfGuests } : null })), total, page: Number(page), pages: Math.ceil(total / 25) };
}
const GUEST_CATEGORIES = ["VIP", "Family", "Friend", "Colleague", "Guest"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function normalizeEmail(value) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string" || value.trim().length > 254 || (value.trim() && !EMAIL.test(value.trim()))) throw fail(400, "Check the email address.");
  return value.trim().toLowerCase();
}
// Optional personal fields: omitted keeps the stored value, blank clears it.
const optional = (input, key, name, maximum) => (input[key] === undefined ? {} : { [key]: text(input[key], name, maximum, false) });
function guestInput(input, editing) {
  only(input, ["guestName", "allowedGuests", "category", "phoneNumber", "email", "group", "greeting", "customMessage", ...(editing ? ["revision"] : [])]);
  const guestName = text(input.guestName, "guest name", 160);
  if (!Number.isInteger(input.allowedGuests) || input.allowedGuests < 1 || input.allowedGuests > 10) throw fail(400, "Invitation allowance must be between 1 and 10.");
  if (!GUEST_CATEGORIES.includes(input.category)) throw fail(400, "Choose a guest category.");
  if (editing) revision(input.revision);
  const values = { guestName, allowedGuests: input.allowedGuests, category: input.category, ...(input.phoneNumber !== undefined ? { phoneNumber: normalizePhone(input.phoneNumber) } : {}),
    ...(input.email !== undefined ? { email: normalizeEmail(input.email) } : {}), ...optional(input, "group", "group", 60), ...optional(input, "greeting", "greeting", 160), ...optional(input, "customMessage", "personal message", 1000) };
  if (values.greeting === "") values.greeting = DEFAULT_GREETING;
  if (values.customMessage === "") values.customMessage = DEFAULT_NOTE;
  return values;
}
async function createGuest(accountId, id, key, input) {
  const event = await ready(accountId, id);
  if (typeof key !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) throw fail(400, "A valid creation retry key is required.");
  const values = guestInput(input, false);
  key = key.toLowerCase();
  const fingerprint = crypto.createHash("sha256").update(JSON.stringify(values)).digest("hex");
  await ensureIndexes(WorkspaceInvitation);
  const find = () => WorkspaceInvitation.findOne({ workspaceId: id, creationKey: key }).select("+creationFingerprint");
  let guest = await find();
  if (!guest) {
    try {
      guest = await mongoose.connection.transaction(async session => {
        // Lock the event, then count: concurrent creations contend on the same
        // document, so the guest limit cannot be overrun.
        await EventWorkspace.updateOne({ _id: event._id }, { $inc: { guestWriteRevision: 1 } }, { session });
        await attachEntitlement(event, session);
        const tier = entitlementOf(event)?.tier;
        const limit = guestLimit(tier);
        const people = await admittedPeople(id, session) + values.allowedGuests;
        if (people > limit) throw Object.assign(fail(409, limitMessage(tier, limit, people)), { code: "GUEST_LIMIT_REACHED" });
        const [created] = await WorkspaceInvitation.create([{ workspaceId: id, userId: accountId, greeting: DEFAULT_GREETING, customMessage: DEFAULT_NOTE, ...values, slug: crypto.randomBytes(24).toString("hex"), creationKey: key, creationFingerprint: fingerprint }], { session });
        return created;
      }, TRANSACTION);
    }
    catch (error) { if (error.code !== 11000) throw error; guest = await find(); if (!guest) throw error; }
  }
  if (guest.creationFingerprint !== fingerprint || guest.revokedAt) throw fail(409, "This creation key was already used. Start a new guest entry.");
  return guestPublic(guest);
}
async function editGuest(accountId, id, guestId, input, revoke = false) {
  await ready(accountId, id);
  if (!mongoose.isValidObjectId(guestId)) throw fail(404, "Guest not found.");
  if (revoke) { only(input, ["revision"]); revision(input.revision); }
  const values = revoke ? {} : guestInput(input, true);
  return runRsvpTransaction(guestId, async session => {
    if (!session) throw fail(503, "Event invitations require a replica-set database.");
    const guest = await WorkspaceInvitation.findOne({ _id: guestId, workspaceId: id, userId: accountId, revokedAt: null }).session(session);
    if (!guest) throw fail(404, "Guest not found.");
    if ((guest.__v || 0) !== input.revision) throw fail(409, "This guest changed in another tab. Reload before editing.");
    const response = await RSVP.findOne({ workspaceId: id, invitationId: guestId }).sort(currentSort).session(session);
    if (!revoke && response?.attending === "Yes" && values.allowedGuests < response.numberOfGuests) throw fail(409, "The allowance cannot be lower than the confirmed attendance.");
    if (!revoke && values.allowedGuests > guest.allowedGuests) {
      // A larger party counts against the plan. Lock the event so concurrent
      // creations and edits cannot overrun the limit together.
      await EventWorkspace.updateOne({ _id: id }, { $inc: { guestWriteRevision: 1 } }, { session });
      const event = await attachEntitlement(await EventWorkspace.findById(id).session(session), session);
      const tier = entitlementOf(event)?.tier;
      const limit = guestLimit(tier);
      const people = await admittedPeople(id, session, guestId) + values.allowedGuests;
      if (people > limit) throw Object.assign(fail(409, limitMessage(tier, limit, people)), { code: "GUEST_LIMIT_REACHED" });
    }
    Object.assign(guest, values);
    if (revoke) guest.revokedAt = new Date();
    guest.rsvpRevision += 1;
    await guest.save({ session });
    return guestPublic(guest);
  });
}
async function saveSettings(accountId, id, input) {
  only(input, ["revision", "template", "accent", "message", "published", "rsvpDeadline", "font", "layout", "imagery", "tone", "mood", "showDescription", "photoPlacement", "opening", "artwork", "footer", "guestTheme", "registration"]);
  revision(input.revision);
  const event = await ready(accountId, id);
  if (event.__v !== input.revision) throw fail(409, "This event changed in another tab. Reload before saving.");
  if (typeof input.published !== "boolean" || !INVITATION_TEMPLATES.includes(input.template) || typeof input.accent !== "string" || !/^#[0-9a-f]{6}$/i.test(input.accent)) throw fail(400, "Check invitation settings.");
  // Design choices are optional: an older client that omits them keeps what is saved.
  const current = settings(event);
  const choose = (key, allowed) => {
    if (input[key] === undefined) return current[key];
    if (!allowed.includes(input[key])) throw fail(400, "Check invitation settings.");
    return input[key];
  };
  const design = { font: choose("font", INVITATION_FONTS), layout: choose("layout", INVITATION_LAYOUTS), imagery: choose("imagery", INVITATION_IMAGERY), tone: choose("tone", INVITATION_TONES), mood: choose("mood", [...INVITATION_MOODS, null]), showDescription: choose("showDescription", [true, false]), photoPlacement: choose("photoPlacement", INVITATION_PHOTO_PLACEMENTS), opening: choose("opening", INVITATION_OPENINGS), artwork: choose("artwork", INVITATION_ARTWORK), footer: choose("footer", INVITATION_FOOTERS) };
  const guestTheme = choose("guestTheme", [...GUEST_THEMES, null]);
  // Hiding the footer is for paying organizers on any plan. A footer already hidden (an
  // invitation published before the footer existed) stays as it is.
  if (design.footer === "hidden" && current.footer !== "hidden" && !entitlementOf(event)) throw Object.assign(fail(402, "Activate a plan for this event to hide the Made with VowLink footer."), { code: "PLAN_REQUIRED" });
  const registration = registrationInput(input.registration, current.registration, event);
  if (input.published && !invitationsEnabled()) throw fail(403, "Publishing for new events is not enabled. No paid plan has been applied.");
  if (input.published && !event.invitationSettings?.published && ["cancelled", "archived"].includes(lifecycleRules.stateOf(event))) throw Object.assign(fail(409, "A cancelled or archived event cannot be published."), { code: "EVENT_NOT_PUBLISHABLE" });
  if (input.published && event.adminRestriction?.restricted) throw Object.assign(fail(403, "VowLink has restricted this event. Contact support before publishing."), { code: "EVENT_RESTRICTED" });
  if (input.published && !event.invitationSettings?.published) {
    // Publishing needs this event's own plan, covering its current guest list.
    const tier = entitlementOf(event)?.tier;
    if (!tier) throw Object.assign(fail(402, "Activate a plan for this event before publishing."), { code: "PLAN_REQUIRED" });
    const people = await admittedPeople(id);
    if (people > planFor(tier).guests) throw Object.assign(fail(409, `This event invites ${people} guests (people, including party sizes); its ${planFor(tier).label} plan includes ${planFor(tier).guests}. Upgrade the plan or reduce the guest list before publishing.`), { code: "GUEST_LIMIT_REACHED" });
  }
  // Every design, original or new, is open on every plan (decided 19 December 2026).
  const deadline = input.rsvpDeadline === null ? null : new Date(input.rsvpDeadline);
  if (deadline && (!Number.isFinite(deadline.getTime()) || typeof input.rsvpDeadline !== "string")) throw fail(400, "Check the RSVP deadline.");
  event.invitationSettings = { template: input.template, accent: input.accent, message: text(input.message, "invitation message", 2000), ...design, ...(guestTheme ? { guestTheme } : {}), published: input.published, ...(registration ? { registration } : {}),
    // The photo changes only through its upload route; a design save keeps it.
    ...(event.invitationSettings?.photo ? { photo: event.invitationSettings.photo.toObject() } : {}),
    // Music too changes only through its own route.
    ...(event.invitationSettings?.music ? { music: event.invitationSettings.music.toObject() } : {}) };
  // Refund eligibility depends on whether the event was ever published.
  if (input.published && !event.firstPublishedAt) event.firstPublishedAt = new Date();
  event.shared.rsvpDeadline = deadline;
  try { await event.save(); } catch (error) { if (error.name === "VersionError") throw fail(409, "This event changed in another tab. Reload before saving."); throw error; }
  return { event: workspacePublic(event), settings: settings(event), publicationEnabled: invitationsEnabled(), plan: planSummary(event) };
}
// Open registration settings. The public link slug is issued once and kept.
function registrationInput(value, current, event) {
  if (value === undefined) return event.invitationSettings?.registration ? current : null;
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => !["enabled", "maxPeople", "partyMax", "slug"].includes(key))) throw fail(400, "Check the registration settings.");
  if (typeof value.enabled !== "boolean") throw fail(400, "Check the registration settings.");
  const maxPeople = value.maxPeople === null || value.maxPeople === undefined || value.maxPeople === "" ? null : value.maxPeople;
  if (maxPeople !== null && (!Number.isInteger(maxPeople) || maxPeople < 1 || maxPeople > 500)) throw fail(400, "Registration capacity must be between 1 and 500 people, or left blank.");
  const partyMax = value.partyMax === undefined ? current.partyMax : value.partyMax;
  if (!Number.isInteger(partyMax) || partyMax < 1 || partyMax > 10) throw fail(400, "People per registration must be between 1 and 10.");
  const slug = current.slug || (value.enabled ? crypto.randomBytes(12).toString("hex") : undefined);
  return { enabled: value.enabled, maxPeople, partyMax, ...(slug ? { slug } : {}) };
}
async function publicInvitation(token, session) {
  if (!invitationsEnabled() || !/^[a-f0-9]{48}$/.test(token)) throw fail(404, "Invitation not available.");
  const guest = await WorkspaceInvitation.findOne({ slug: token, revokedAt: null }).session(session || null);
  if (!guest) throw fail(404, "Invitation not available.");
  // Legacy account deletion does not cascade this additive collection. An
  // orphaned capability must never remain public after its owner disappears.
  if (!await User.exists({ _id: guest.userId, role: "user" }).session(session || null)) throw fail(404, "Invitation not available.");
  const event = await EventWorkspace.findOne({ _id: guest.workspaceId, ownerUserId: guest.userId, dataSource: "workspace", setupState: "ready", "invitationSettings.published": true, "adminRestriction.restricted": { $ne: true } }).session(session || null);
  if (!event) throw fail(404, "Invitation not available.");
  // Archived events close every guest link (Milestone 6 lifecycle).
  if (!lifecycleRules.guestAccess(event).open) throw Object.assign(fail(410, lifecycleRules.guestAccess(event).message), { code: "EVENT_ENDED" });
  // Defense in depth: a published flag without this event's own plan is not public.
  if (!entitlementOf(await attachEntitlement(event, session))) throw fail(404, "Invitation not available.");
  return { guest, event };
}
async function publicView(token) {
  const { guest, event } = await publicInvitation(token);
  const response = await RSVP.findOne({ workspaceId: event._id, invitationId: guest._id }).sort(currentSort);
  const config = settings(event);
  // The entry QR is a guest capability; issue it only for a confirmed attendee
  // of an event whose check-in tool is available.
  const entry = featureAccess(event, "checkIn").available && response?.attending === "Yes" && response.numberOfGuests > 0
    ? { token: await require("./workspaceCheckIn").ensureCheckInToken(guest), checkedIn: Boolean(guest.checkedIn) } : null;
  return { event: { type: event.type, shared: event.shared, [detailKey(event.type)]: event[detailKey(event.type)] }, settings: publicSettings(config, event), guest: { guestName: guest.guestName, allowedGuests: guest.allowedGuests, greeting: personal(guest.greeting, DEFAULT_GREETING), customMessage: personal(guest.customMessage, DEFAULT_NOTE) }, response: response ? { attending: response.attending, numberOfGuests: response.numberOfGuests } : null, closed: Boolean(config.rsvpDeadline && Date.now() > new Date(config.rsvpDeadline).getTime()) || !lifecycleRules.guestAccess(event).rsvp,
    lifecycle: { state: lifecycleRules.stateOf(event), notice: lifecycleRules.guestAccess(event).message, previousDate: event.lifecycle?.previousDate || null, dateToBeAnnounced: Boolean(event.lifecycle?.status === "postponed" && event.lifecycle?.dateToBeAnnounced) },
    content: await require("./workspaceContent").publicContent(event), entry };
}
async function respond(token, input) {
  only(input, ["guestName", "phone", "guestEmail", "attending", "numberOfGuests", "mealPreference", "message"]);
  const values = { guestName: text(input.guestName, "name", 160), phone: text(input.phone, "phone", 40), guestEmail: text(input.guestEmail, "email", 254, false), attending: input.attending, mealPreference: input.mealPreference || "No Preference", message: text(input.message, "message", 2000, false), headcountConfirmed: true };
  if (values.phone.length < 7 || (values.guestEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.guestEmail)) || !["Yes", "No"].includes(values.attending) || !["No Preference", "Chicken", "Fish", "Vegetarian", "Vegan"].includes(values.mealPreference)) throw fail(400, "Check your response details.");
  const initial = await publicInvitation(token);
  await ensureIndexes(RSVP);
  for (let attempt = 0; attempt < 2; attempt++) {
    try { return await runRsvpTransaction(initial.guest._id, async session => {
      if (!session) throw fail(503, "Event invitations require a replica-set database.");
      const { guest, event } = await publicInvitation(token, session);
      const config = settings(event);
      if (config.rsvpDeadline && Date.now() > new Date(config.rsvpDeadline).getTime()) throw fail(403, "RSVP is closed. Please contact the organizer.");
      if (!lifecycleRules.guestAccess(event).rsvp) throw Object.assign(fail(403, lifecycleRules.guestAccess(event).message), { code: "RSVP_CLOSED" });
      const count = input.attending === "No" ? 0 : input.numberOfGuests;
      if (!Number.isInteger(count) || count < (input.attending === "Yes" ? 1 : 0) || count > guest.allowedGuests) throw fail(400, "Confirmed guest count must be within your invitation allowance.");
      const options = session ? { session } : {};
      await EventWorkspace.updateOne({ _id: event._id }, { $inc: { responseRevision: 1 } }, options);
      await WorkspaceInvitation.updateOne({ _id: guest._id }, { $set: { hasRSVPed: true }, $inc: { rsvpRevision: 1 } }, options);
      // Recheck after acquiring write locks; never send messages from this path.
      if (config.rsvpDeadline && Date.now() > new Date(config.rsvpDeadline).getTime()) throw fail(403, "RSVP is closed. Please contact the organizer.");
      // A new or changed message always returns to moderation; unchanged keeps its status.
      const previous = await RSVP.findOne({ currentKey: `workspace:${guest._id}` }).select("message wishStatus").session(session || null);
      // New responses count against the plan; edits to an existing response never do.
      if (!previous) {
        const active = new Set((await WorkspaceInvitation.find({ workspaceId: event._id, revokedAt: null }).select("_id").session(session || null).lean()).map(item => String(item._id)));
        const answered = (await currentResponses(event._id, session)).filter(item => active.has(String(item.invitationId))).length;
        if (answered >= planFor(entitlementOf(event).tier).guests) throw fail(403, "This event is not accepting new responses. Please contact the organizer.");
      }
      const wish = values.message ? { $set: { wishStatus: previous?.message === values.message && previous.wishStatus ? previous.wishStatus : "pending" } } : { $unset: { wishStatus: 1 } };
      await RSVP.findOneAndUpdate({ currentKey: `workspace:${guest._id}` }, { $set: { ...values, invitationId: guest._id, workspaceId: event._id, numberOfGuests: count, ...wish.$set }, ...(wish.$unset ? { $unset: wish.$unset } : {}) }, { ...options, upsert: true, runValidators: true, setDefaultsOnInsert: true });
      return { attending: values.attending, numberOfGuests: count };
    }); } catch (error) { if (error.code !== 11000 || attempt === 1) throw error; }
  }
}
module.exports = { planSummary, admittedPeople, dashboard, listGuests, createGuest, editGuest, saveSettings, publicView, respond, ready, currentResponses, publicInvitation,
  settings, publicSettings, guestPublic, normalizePhone, normalizeEmail, limitMessage, fail, only, text, GUEST_CATEGORIES, DEFAULT_GREETING, DEFAULT_NOTE, personal, TRANSACTION };
