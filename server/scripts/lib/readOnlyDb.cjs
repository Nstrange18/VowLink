// Shared guards for operator scripts that must never change data.
const { isLocalMongoUri } = require("../../utils/runtimeSafety");

const WRITE_ACTIONS = new Set(["insert", "update", "remove", "dropCollection", "createIndex", "dropDatabase", "createCollection"]);

// Against a remote database, require an authenticated user with no write privilege.
// A local database (no auth) is allowed for testing.
async function assertReadOnlyUser(db, uri) {
  if (isLocalMongoUri(uri)) return;
  const status = await db.admin().command({ connectionStatus: 1, showPrivileges: true });
  const users = status.authInfo?.authenticatedUsers || [];
  const canWrite = (status.authInfo?.authenticatedUserPrivileges || []).some((privilege) => (privilege.actions || []).some((action) => WRITE_ACTIONS.has(action)));
  if (!users.length || canWrite) {
    throw new Error("Use a dedicated read-only database user (role: read on the VowLink database). This user can write, or is not authenticated.");
  }
}

// Only read operations are reachable through the returned handle.
const READS = new Set(["find", "findOne", "countDocuments", "estimatedDocumentCount", "aggregate", "distinct"]);
const readOnly = (db) => ({ collection: (name) => new Proxy(db.collection(name), {
  get(target, prop) {
    if (typeof target[prop] === "function" && !READS.has(prop)) throw new Error(`Write-capable operation ${String(prop)} is not allowed here.`);
    if (prop === "aggregate") return (pipeline, options) => {
      if (pipeline.some((stage) => "$out" in stage || "$merge" in stage)) throw new Error("Aggregation output stages are not allowed here.");
      return target.aggregate(pipeline, options);
    };
    return typeof target[prop] === "function" ? target[prop].bind(target) : target[prop];
  } }) });

const CONNECT_OPTIONS = { readPreference: "secondaryPreferred", serverSelectionTimeoutMS: 15000, autoIndex: false, autoCreate: false };

module.exports = { assertReadOnlyUser, readOnly, CONNECT_OPTIONS, WRITE_ACTIONS };
