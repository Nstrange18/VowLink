const jwt = require("jsonwebtoken");
// Mounted before legacy APIs. Reload account mode; never trust token mode/role claims.
async function legacyEventBoundary(req, res, next) {
  const path = req.path;
  // A signed-in event owner may still be a guest/staff member of an existing
  // wedding. These handlers retain their invitation/PIN/token authorization.
  if ((req.method === "GET" && /^\/invitations\/slug\/[^/]+(?:\/wishes)?\/?$/.test(path)) ||
      (["GET", "POST", "PATCH"].includes(req.method) && path.startsWith("/invitations/check-in/")) ||
      (req.method === "POST" && /^\/rsvps\/?$/.test(path)) ||
      (req.method === "POST" && path === "/analytics/visit") ||
      (req.method === "POST" && path === "/auth/registry/verify")) return next();
  if (/^\/auth\/(login|signup|refresh|forgot-password|reset-password(?:\/[^/]+)?|change-password)$/.test(path) ||
      (path === "/auth/me" && req.method === "GET")) return next();
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return next(); // Public guest/callback contracts retain their existing authentication.
  try {
    let claims;
    try { claims = jwt.verify(token, process.env.JWT_SECRET); } catch { return next(); }
    const User = require("../models/User");
    const user = await User.findById(claims.id).select("accountMode role").lean();
    // Platform staff accounts own no events; admin routes check their own permissions.
    if (user?.role === "admin") return next();
    if (user?.accountMode === "events") return res.status(403).json({ message: "These tools are not available for new event accounts.", code: "EVENT_TOOLS_UNAVAILABLE" });
    return next();
  } catch { return res.status(503).json({ message: "Could not verify account access. Please retry." }); }
}
module.exports = { legacyEventBoundary };
