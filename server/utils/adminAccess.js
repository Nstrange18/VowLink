// Platform administration roles and permissions (Milestone 5).
//
// Access comes only from the account's stored `adminRoles`, read fresh from the
// database on every admin request. A token claim, a request body or anything
// the browser sends never grants access. The account must also be a platform
// account (role "admin") and not suspended.
const ROLES = {
  super_admin: { label: "Super Admin", permissions: "*" },
  moderator: { label: "Moderator", permissions: ["overview.read", "users.read", "events.read", "events.moderate", "vendors.read", "vendors.review", "moderation.manage", "audit.read"] },
  finance: { label: "Finance", permissions: ["overview.read", "users.read", "events.read", "vendors.read", "payments.read", "payments.review", "audit.read"] },
  support: { label: "Support", permissions: ["overview.read", "users.read", "events.read", "vendors.read", "payments.read"] },
};
const PERMISSIONS = [
  "overview.read", "users.read", "users.manage", "roles.manage", "legacy.manage",
  "events.read", "events.moderate", "vendors.read", "vendors.review", "moderation.manage",
  "payments.read", "payments.review", "notifications.manage", "platform.read", "audit.read",
];
const ROLE_KEYS = Object.keys(ROLES);

const isActive = (user) => (user?.accountStatus?.state || "active") === "active";
function permissionsFor(user) {
  if (!user || user.role !== "admin" || !isActive(user)) return [];
  const roles = (user.adminRoles || []).filter((role) => ROLES[role]);
  if (roles.includes("super_admin")) return [...PERMISSIONS];
  return [...new Set(roles.flatMap((role) => ROLES[role].permissions))];
}
const can = (user, permission) => permissionsFor(user).includes(permission);
const isSuperAdmin = (user) => can(user, "roles.manage");
const isAdmin = (user) => permissionsFor(user).length > 0;

const ADMIN_FIELDS = "email displayName partner1Name partner2Name role adminRoles accountStatus";
// Express middleware: loads the signed-in account and checks one permission.
function requirePermission(permission) {
  if (!PERMISSIONS.includes(permission)) throw new Error(`Unknown admin permission ${permission}`);
  return async function adminPermission(req, res, next) {
    try {
      if (!req.user?.id) return res.status(401).json({ message: "Not authorised. No token." });
      const user = await require("../models/User").findById(req.user.id).select(ADMIN_FIELDS).lean();
      if (!isAdmin(user)) return res.status(403).json({ message: "Access denied. VowLink admins only.", code: "ADMIN_ONLY" });
      if (!can(user, permission)) return res.status(403).json({ message: "Your admin role does not include this.", code: "ADMIN_PERMISSION_REQUIRED", permission });
      req.admin = { id: String(user._id), email: user.email, roles: user.adminRoles || [], permissions: permissionsFor(user) };
      return next();
    } catch {
      return res.status(503).json({ message: "Could not verify admin access. Please retry." });
    }
  };
}

module.exports = { ROLES, ROLE_KEYS, PERMISSIONS, permissionsFor, can, isAdmin, isSuperAdmin, isActive, requirePermission };
