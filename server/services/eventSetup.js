const mongoose = require("mongoose");
const crypto = require("node:crypto");
const { validateEventCreation } = require("../utils/eventContracts");
const failure = (status, code, message) => Object.assign(new Error(message), { status, code });
const canonical = (value) => value instanceof Date ? value.toISOString() : Array.isArray(value) ? value.map(canonical) :
  value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
function draftLimit() {
  const limit = Number(process.env.MAX_UNFINISHED_EVENT_DRAFTS || 5);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw failure(503, "DRAFT_LIMIT_CONFIGURATION", "Event creation is temporarily unavailable.");
  return limit;
}
async function eventAccount(accountId) {
  if (!mongoose.isObjectIdOrHexString(accountId)) throw failure(401, "ACCOUNT_REQUIRED", "Sign in to continue.");
  const account = await require("../models/User").findById(accountId).select("_id role accountMode partner1Name partner2Name tier").lean();
  if (!account) throw failure(401, "ACCOUNT_REQUIRED", "Account no longer exists.");
  if (account.role !== "user") throw failure(403, "EVENT_OWNER_REQUIRED", "An event owner account is required.");
  return account;
}
const workspacePublic = (workspace) => ({ id: workspace._id, type: workspace.type, setupState: workspace.setupState,
  shared: workspace.shared, wedding: workspace.wedding, birthday: workspace.birthday, host: workspace.host, revision: workspace.__v,
  updatedAt: workspace.updatedAt, lifecycle: require("../utils/eventLifecycle").summary(workspace) });

async function createEventDraft({ accountId, retryKey, input }) {
  // UUID v4, scoped to the authenticated owner, with a durable unique index.
  if (typeof retryKey !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(retryKey)) {
    throw failure(400, "INVALID_RETRY_KEY", "A valid creation retry key is required.");
  }
  retryKey = retryKey.toLowerCase();
  const values = await validateEventCreation(input);
  const fingerprint = crypto.createHash("sha256").update(JSON.stringify(canonical(values))).digest("hex");
  await eventAccount(accountId);
  const User = require("../models/User"), Workspace = require("../models/EventWorkspace");
  const limit = draftLimit();
  await Promise.all([User, Workspace].map(require("../utils/ensureIndexes").ensureIndexes));
  return mongoose.connection.transaction(async (session) => {
    // Serialize creation per owner so distinct concurrent keys cannot overrun the cap.
    const owner = await User.findOneAndUpdate({ _id: accountId, role: "user" }, { $inc: { eventWriteRevision: 1 } },
      { session, returnDocument: "after" }).select("_id");
    if (!owner) throw failure(401, "ACCOUNT_REQUIRED", "Account no longer exists.");
    const previous = await Workspace.findOne({ ownerUserId: accountId, creationKey: retryKey }).select("+creationFingerprint").session(session);
    if (previous) {
      if (previous.creationFingerprint !== fingerprint) throw failure(409, "RETRY_KEY_REUSED", "This retry key was used for different event details.");
      return { workspace: previous, replayed: true };
    }
    const count = await Workspace.countDocuments({ ownerUserId: accountId, dataSource: "workspace", setupState: "draft" }).session(session);
    if (count >= limit) throw failure(409, "DRAFT_LIMIT_REACHED", `You can have up to ${limit} unfinished drafts. Complete an existing draft first.`);
    const workspace = new Workspace({ ...values, ownerUserId: accountId, creationKey: retryKey, creationFingerprint: fingerprint });
    await workspace.save({ session });
    return { workspace, replayed: false };
  }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, readPreference: "primary" });
}
async function editableEvent(accountId, workspaceId) {
  await eventAccount(accountId);
  if (!mongoose.isObjectIdOrHexString(workspaceId)) throw failure(404, "EVENT_UNAVAILABLE", "Event not found.");
  const workspace = await require("../models/EventWorkspace").findOne({ _id: workspaceId, ownerUserId: accountId, dataSource: "workspace" });
  if (!workspace) throw failure(404, "EVENT_UNAVAILABLE", "Event not found.");
  return workspace;
}
async function saveEventSetup({ accountId, workspaceId, input }) {
  if (!input || Object.keys(input).some((key) => !["shared", "wedding", "birthday", "host", "revision", "complete"].includes(key)) ||
      !Number.isInteger(input.revision) || input.revision < 0 || typeof input.complete !== "boolean") {
    throw failure(400, "INVALID_SETUP", "Valid setup details and revision are required.");
  }
  const workspace = await editableEvent(accountId, workspaceId);
  if (workspace.__v !== input.revision) throw failure(409, "SETUP_CONFLICT", "This event changed elsewhere. Reload before saving.");
  // Completed events always undergo full completion validation, even if an old
  // client submits complete:false. Never downgrade them to an unfinished draft.
  const complete = workspace.setupState === "ready" || input.complete;
  const values = await validateEventCreation({ type: workspace.type, shared: input.shared,
    ...(input.wedding !== undefined ? { wedding: input.wedding } : {}), ...(input.birthday !== undefined ? { birthday: input.birthday } : {}), ...(input.host !== undefined ? { host: input.host } : {}) });
  if (!Object.hasOwn(input.shared || {}, "rsvpDeadline") && workspace.shared?.rsvpDeadline) values.shared.rsvpDeadline = workspace.shared.rsvpDeadline;
  workspace.shared = values.shared;
  workspace.wedding = values.wedding;
  workspace.birthday = values.birthday;
  workspace.host = values.host;
  workspace.setupState = complete ? "ready" : "draft";
  try { await workspace.save(); }
  catch (error) {
    if (error.name === "VersionError") throw failure(409, "SETUP_CONFLICT", "This event changed elsewhere. Reload before saving.");
    throw error;
  }
  return workspace;
}
module.exports = { eventAccount, workspacePublic, draftLimit, createEventDraft, editableEvent, saveEventSetup };
