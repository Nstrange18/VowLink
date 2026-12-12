const AdminAuditLog = require("../models/AdminAuditLog");

// Writes one audit entry for a Super Admin change. Callers pass `admin` from
// requirePermission (req.admin). Values are trimmed so no secrets or large
// documents land in the log.
const clip = (value) => {
  if (value === undefined || value === null) return value;
  const text = JSON.stringify(value);
  return text.length > 2000 ? { truncated: text.slice(0, 2000) } : value;
};
async function record(admin, { action, targetType, targetId, summary, reason = "", before, after }, session) {
  if (!admin?.id || !admin?.email) throw new Error("Audit entries need the acting admin.");
  const [entry] = await AdminAuditLog.create([{ actorId: admin.id, actorEmail: admin.email, action, targetType, targetId: String(targetId),
    summary: String(summary).slice(0, 300), reason: String(reason || "").slice(0, 1000), before: clip(before), after: clip(after) }], session ? { session } : undefined);
  return entry;
}
const view = (e) => ({ id: String(e._id), at: e.createdAt, actor: e.actorEmail, action: e.action, targetType: e.targetType, targetId: e.targetId,
  summary: e.summary, reason: e.reason, before: e.before ?? null, after: e.after ?? null });
async function list(query = {}) {
  const filter = {};
  if (typeof query.targetType === "string" && query.targetType) filter.targetType = query.targetType;
  if (typeof query.targetId === "string" && query.targetId) filter.targetId = query.targetId;
  if (typeof query.action === "string" && query.action) filter.action = query.action;
  const page = Math.max(1, Math.min(500, Number.parseInt(query.page, 10) || 1));
  const [items, total] = await Promise.all([
    AdminAuditLog.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 50).limit(50).lean(),
    AdminAuditLog.countDocuments(filter),
  ]);
  return { entries: items.map(view), total, page, pages: Math.max(1, Math.ceil(total / 50)) };
}
const forTarget = async (targetType, targetId, limit = 30) => (await AdminAuditLog.find({ targetType, targetId: String(targetId) }).sort({ createdAt: -1 }).limit(limit).lean()).map(view);

module.exports = { record, list, forTarget };
