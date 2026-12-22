const jwt = require("jsonwebtoken");
const { isSuspended } = require("../utils/suspendedAccounts");

const protect = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Not authorised. No token." });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded; // { id, partner1Name, partner2Name, email }
  } catch {
    return res.status(401).json({ message: "Not authorised. Invalid token." });
  }
  if (await isSuspended(req.user.id)) {
    return res.status(403).json({ message: "This account is suspended. Contact VowLink support.", code: "ACCOUNT_SUSPENDED" });
  }
  next();
};

module.exports = { protect };
