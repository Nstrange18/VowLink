// Kept for older imports. Super Admin access now comes from stored admin roles
// (utils/adminAccess.js); there is no hardcoded owner email any more.
const { isSuperAdmin, requirePermission } = require("./adminAccess");
const protectSuperAdmin = requirePermission("roles.manage");
module.exports = { isSuperAdmin, protectSuperAdmin };
