#!/usr/bin/env node
// Controlled migration path for platform admin roles (Milestone 5).
//
// The old Super Admin check was a hardcoded email. Access now comes from the
// account's stored adminRoles. Run this once per environment, from a machine
// with database access, to give the existing owner account its role:
//
//   node scripts/grant-admin-role.cjs --email owner@example.com --role super_admin --confirm
//
// Without --confirm it only prints what it would change. It refuses accounts
// that own events or a vendor profile, so customer accounts never become staff.
// Roles: super_admin, moderator, finance, support. Use --remove to take one away.
require("dotenv").config();
const mongoose = require("mongoose");
const { ROLE_KEYS } = require("../utils/adminAccess");

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : undefined; };
const has = (name) => process.argv.includes(`--${name}`);

async function main() {
  const email = String(arg("email") || "").trim().toLowerCase();
  const role = String(arg("role") || "");
  if (!email || !ROLE_KEYS.includes(role)) throw new Error(`Usage: --email <address> --role <${ROLE_KEYS.join("|")}> [--remove] [--confirm]`);
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not set.");
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const User = require("../models/User");
  const user = await User.findOne({ email });
  if (!user) throw new Error(`No account with email ${email}.`);
  const [events, vendor] = await Promise.all([require("../models/EventWorkspace").countDocuments({ ownerUserId: user._id, dataSource: "workspace" }), require("../models/VendorProfile").exists({ userId: user._id })]);
  if (user.role !== "admin" && (events || vendor)) throw new Error("This account owns events or a vendor profile. Create a separate staff account instead.");
  const current = user.adminRoles || [];
  const next = has("remove") ? current.filter((r) => r !== role) : [...new Set([...current, role])];
  console.log(`${email} (${mongoose.connection.name}): role ${user.role} → admin; adminRoles [${current.join(", ")}] → [${next.join(", ")}]`);
  if (!has("confirm")) { console.log("Dry run. Add --confirm to apply."); return; }
  await User.updateOne({ _id: user._id }, { $set: { role: "admin", adminRoles: next } });
  const AdminAuditLog = require("../models/AdminAuditLog");
  await AdminAuditLog.create({ actorId: user._id, actorEmail: "grant-admin-role script", action: "user.roles", targetType: "user", targetId: String(user._id),
    summary: `Admin roles for ${email} set by script: ${next.join(", ") || "none"}`, before: { roles: current }, after: { roles: next } });
  console.log("Done.");
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
