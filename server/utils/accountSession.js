const jwt = require("jsonwebtoken");
const accountPublic = (user) => ({ id: user._id, displayName: user.displayName, email: user.email,
  phone: user.phone || "", role: user.role, accountMode: user.accountMode,
  legacyWedding: user.accountMode !== "events" && Boolean(user.partner1Name && user.partner2Name),
  adminPermissions: require("./adminAccess").permissionsFor(user) });
const identityClaims = (user) => ({ id: user._id, email: user.email, role: user.role, accountMode: user.accountMode });
const accountSession = (user) => ({
  accessToken: jwt.sign(identityClaims(user), process.env.JWT_SECRET, { expiresIn: "1h" }),
  refreshToken: jwt.sign({ id: user._id }, process.env.JWT_REFRESH_SECRET, { expiresIn: "30d" }),
  user: accountPublic(user),
});
module.exports = { accountPublic, identityClaims, accountSession };
