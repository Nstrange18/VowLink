const mongoose = require("mongoose");
const { weddingContentFromAccount } = require("../utils/workspaceFields");
const failure = (status, code, message) => Object.assign(new Error(message), { status, code });
const sameId = (left, right) => mongoose.isObjectIdOrHexString(left) && mongoose.isObjectIdOrHexString(right) &&
  new mongoose.Types.ObjectId(left).equals(right);
function assertEventAccount(account) {
  if (account.role === "admin") throw failure(403, "PLATFORM_ACCOUNT", "Platform accounts do not have event workspace access.");
  if (account.role !== "user") throw failure(409, "AMBIGUOUS_ACCOUNT_ROLE", "Account role needs review before resolving an event workspace.");
}
function assertDefaultWorkspaceMapping(account, workspace) {
  assertEventAccount(account);
  if (!workspace || !sameId(workspace.ownerUserId, account._id) ||
      !sameId(account.defaultWorkspaceId, workspace._id) || workspace.isDefault !== true || workspace.type !== "wedding" ||
      workspace.dataSource !== "legacy_user" || workspace.entitlementPolicy !== "legacy_account") {
    throw failure(409, "INVALID_WORKSPACE_MAPPING", "Default wedding workspace mapping needs review.");
  }
}

// Phase 1 compatibility adapter for the existing wedding /signup ONLY.
// Phase 2 identity registration must not call this function. No existing-account provisioning.
async function provisionWeddingAccount(values) {
  if (values.role !== undefined && values.role !== "user") assertEventAccount(values);
  const allowed = new Set(["role", "email", "password", "partner1Name", "partner2Name", "couplePhone", "weddingDate",
    "weddingTime", "rsvpDeadline", "venue", "receptionLocation", "weddingColors", "dressCode", "plusOnePolicy", "kidsAllowed"]);
  if (Object.keys(values).some((key) => !allowed.has(key))) {
    throw failure(400, "SIGNUP_FIELDS_RESERVED", "Only new wedding account fields may be provisioned.");
  }
  const User = require("../models/User");
  const EventWorkspace = require("../models/EventWorkspace");
  // Establish the uniqueness constraints before concurrent signups are accepted.
  await Promise.all([User.init(), EventWorkspace.init()]);
  return mongoose.connection.transaction(async (session) => {
    // New couples start with their own colours, maps and the "Made with VowLink" footer.
    const user = new User({ ...values, role: "user", guestPage: { colours: true, directions: true, footer: "shown" } });
    const workspace = new EventWorkspace({ ownerUserId: user._id, isDefault: true, type: "wedding",
      dataSource: "legacy_user", entitlementPolicy: "legacy_account",
      content: weddingContentFromAccount(user), sourceRevision: 0 });
    user.defaultWorkspaceId = workspace._id;
    user.workspaceMigration = { version: 1, state: "legacy", revision: 0 };
    assertDefaultWorkspaceMapping(user, workspace);
    await user.save({ session });
    await workspace.save({ session });
    return user;
  }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, readPreference: "primary" });
}

// accountId must originate from verified authentication, not a caller's owner ID.
async function resolveDefaultWorkspace({ accountId, workspaceId } = {}) {
  if (!mongoose.isObjectIdOrHexString(accountId)) throw failure(401, "ACCOUNT_REQUIRED", "A valid authenticated account is required.");
  if (workspaceId !== undefined && !mongoose.isObjectIdOrHexString(workspaceId)) {
    throw failure(404, "WORKSPACE_UNAVAILABLE", "Wedding workspace not found.");
  }
  const User = require("../models/User");
  const account = await User.findById(accountId).select("_id role defaultWorkspaceId partner1Name partner2Name").lean();
  if (!account) throw failure(401, "ACCOUNT_REQUIRED", "Authenticated account no longer exists.");
  assertEventAccount(account);
  if (!account.defaultWorkspaceId) {
    if (workspaceId !== undefined) throw failure(404, "WORKSPACE_UNAVAILABLE", "Wedding workspace not found.");
    // Missing mapping is not evidence of a wedding on an identity-only account.
    if (!account.partner1Name?.trim() || !account.partner2Name?.trim()) {
      throw failure(409, "LEGACY_WEDDING_REQUIRED", "Account has no identifiable legacy wedding context.");
    }
    return { accountId: account._id, workspaceId: null, workspace: null, authority: "user", kind: "legacy" };
  }
  if (!mongoose.isObjectIdOrHexString(account.defaultWorkspaceId)) {
    throw failure(409, "INVALID_WORKSPACE_MAPPING", "Default wedding workspace mapping needs review.");
  }
  if (workspaceId !== undefined && !sameId(workspaceId, account.defaultWorkspaceId)) {
    throw failure(404, "WORKSPACE_UNAVAILABLE", "Wedding workspace not found.");
  }
  const EventWorkspace = require("../models/EventWorkspace");
  const workspace = await EventWorkspace.findOne({ _id: account.defaultWorkspaceId, ownerUserId: account._id,
    isDefault: true, type: "wedding" }).lean();
  assertDefaultWorkspaceMapping(account, workspace);
  return { accountId: account._id, workspaceId: workspace._id, workspace, authority: "user", kind: "mapped" };
}
// Foundation-only explicit ownership resolver. No public scoped route or switching UI is enabled.
// It never falls back to a default workspace or to User wedding fields.
async function resolveOwnedWorkspace({ accountId, workspaceId } = {}) {
  if (!mongoose.isObjectIdOrHexString(accountId)) throw failure(401, "ACCOUNT_REQUIRED", "A valid authenticated account is required.");
  if (!mongoose.isObjectIdOrHexString(workspaceId)) throw failure(404, "WORKSPACE_UNAVAILABLE", "Event workspace not found.");
  const User = require("../models/User");
  const account = await User.findById(accountId).select("_id role").lean();
  if (!account) throw failure(401, "ACCOUNT_REQUIRED", "Authenticated account no longer exists.");
  assertEventAccount(account);
  const EventWorkspace = require("../models/EventWorkspace");
  const workspace = await EventWorkspace.findOne({ _id: workspaceId, ownerUserId: account._id }).lean();
  if (!workspace) throw failure(404, "WORKSPACE_UNAVAILABLE", "Event workspace not found.");
  return { accountId: account._id, workspaceId: workspace._id, workspace,
    authority: workspace.dataSource === "legacy_user" ? "user" : "workspace", kind: "owned" };
}
module.exports = { provisionWeddingAccount, resolveDefaultWorkspace, resolveOwnedWorkspace, assertDefaultWorkspaceMapping };
