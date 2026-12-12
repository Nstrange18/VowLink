// Super Admin check shared by new routes. Mirrors the existing rule (role
// "admin" and the owner's email). Local QA can add a synthetic reviewer through
// setExtraSuperAdmins(); it is a code hook, never read from the environment or a request.
const OWNER_EMAIL = "nwubachukwuemelie@gmail.com";
let extra = new Set();
const setExtraSuperAdmins = (emails = []) => { extra = new Set(emails.map((e) => String(e).toLowerCase())); };
const isSuperAdmin = (user) => {
  const email = String(user?.email || "").toLowerCase();
  return Boolean(user && user.role === "admin" && (email === OWNER_EMAIL || extra.has(email)));
};
async function protectSuperAdmin(req, res, next) {
  try {
    const user = await require("../models/User").findById(req.user.id).select("email role").lean();
    if (!isSuperAdmin(user)) return res.status(403).json({ message: "Access denied. Super Admins only.", code: "SUPER_ADMIN_ONLY" });
    req.admin = user;
    return next();
  } catch { return res.status(503).json({ message: "Could not verify admin access. Please retry." }); }
}
module.exports = { isSuperAdmin, protectSuperAdmin, setExtraSuperAdmins, OWNER_EMAIL };
