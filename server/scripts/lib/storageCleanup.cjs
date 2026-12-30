// Local disk cleanup that can never touch application media, backups or databases.
//
// Why: on 19 Dec 2026 an ad-hoc cleanup deleted the local QA media folder and with it 49
// test photos. This module is the only supported way to free local disk for VowLink:
// - It plans first and deletes nothing unless the caller passes apply: true.
// - It only considers known disposable build and test caches (or paths you name).
// - Protected paths are refused even when named explicitly, and a folder that contains a
//   protected path is refused too (deleting it would delete what it holds).
// - Nothing outside the repository and the system temp folder is ever considered.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const REPO = path.resolve(__dirname, "..", "..", "..");
const TMP = os.tmpdir();

// Build and test output that is always safe to rebuild.
const DISPOSABLE = Object.freeze([
  "client/dist",
  "client/node_modules/.vite",
  "client/node_modules/.vitest",
  "client/coverage",
  "server/coverage",
  "client/test-results",
  "client/playwright-report",
]);

// Explicit exclusions: application media, backups, active databases, secrets and source.
// Each rule has a reason shown in the plan.
const PROTECTED_RULES = Object.freeze([
  { reason: "persistent QA showcase data (database, media, keys, backups)", test: (p) => /(^|[\\/])\.vowlink-qa([\\/]|$)/i.test(p) },
  { reason: "application media (local QA uploads)", test: (p) => /(^|[\\/])vowlink-qa-media-[^\\/]*([\\/]|$)/i.test(p) },
  { reason: "local QA session state", test: (p) => /(^|[\\/])vowlink-qa-session-[^\\/]*$/i.test(p) },
  { reason: "database data folder", test: (p) => /(^|[\\/])(vowlink-replica-[^\\/]*|mongo[^\\/]*data[^\\/]*|data[\\/]db)([\\/]|$)/i.test(p) },
  { reason: "backup", test: (p) => /backup|\.bak$|\.dump$|(^|[\\/])dump([\\/]|$)/i.test(path.basename(p)) || /[\\/](backups?)([\\/]|$)/i.test(p) },
  { reason: "uploaded media", test: (p) => /[\\/](uploads|media)([\\/]|$)/i.test(path.relative(REPO, p)) && !path.relative(REPO, p).startsWith("..") },
  { reason: "secrets or environment file", test: (p) => /(^|[\\/])\.env([.\\/]|$)/i.test(p) },
  { reason: "source control", test: (p) => /(^|[\\/])\.git([\\/]|$)/.test(p) },
  { reason: "public app assets", test: (p) => /[\\/]client[\\/]public([\\/]|$)/i.test(p) },
]);

const inside = (child, parent) => {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

// A folder holding a MongoDB lock or WiredTiger file is a live or restorable database.
function looksLikeDatabase(dir) {
  try { return ["mongod.lock", "WiredTiger", "WiredTiger.wt"].some((name) => fs.existsSync(path.join(dir, name))); } catch { return false; }
}

function protectionReason(target, extraProtected = []) {
  const p = path.resolve(target);
  if (p === REPO || p === TMP || p === path.parse(p).root || p === os.homedir()) return "a root folder";
  if (!inside(p, REPO) && !inside(p, TMP)) return "outside the repository and the temp folder";
  if (inside(p, REPO) && !DISPOSABLE.some((d) => inside(p, path.join(REPO, d)))
    && /[\\/](client|server)[\\/](src|routes|services|models|utils|scripts|tests|integration)([\\/]|$)/.test(p)) return "source code";
  for (const extra of extraProtected) if (inside(p, path.resolve(extra)) || inside(path.resolve(extra), p)) return `protected by --protect ${extra}`;
  for (const rule of PROTECTED_RULES) if (rule.test(p)) return rule.reason;
  if (looksLikeDatabase(p)) return "database data folder";
  // A folder that contains anything protected is itself protected.
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
    const stack = [p];
    let seen = 0;
    while (stack.length && seen < 20000) {
      const dir = stack.pop();
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        seen += 1;
        const full = path.join(dir, entry.name);
        const hit = PROTECTED_RULES.find((rule) => rule.test(full));
        if (hit) return `contains ${hit.reason} (${path.relative(p, full)})`;
        if (entry.isDirectory()) {
          if (looksLikeDatabase(full)) return `contains a database data folder (${path.relative(p, full)})`;
          if (entry.name !== "node_modules") stack.push(full);
        }
      }
    }
  }
  return null;
}

function sizeOf(target) {
  let total = 0;
  const stack = [target];
  while (stack.length) {
    const item = stack.pop();
    let stat;
    try { stat = fs.lstatSync(item); } catch { continue; }
    if (stat.isDirectory()) { try { for (const name of fs.readdirSync(item)) stack.push(path.join(item, name)); } catch { /* unreadable */ } }
    else total += stat.size;
  }
  return total;
}

// Returns { remove: [{ path, bytes }], keep: [{ path, reason }] } and deletes only with apply.
function cleanup({ paths = [], protect = [], apply = false, includeDefaults = true } = {}) {
  const candidates = [...(includeDefaults ? DISPOSABLE.map((d) => path.join(REPO, d)) : []), ...paths.map((p) => path.resolve(p))];
  const plan = { remove: [], keep: [], applied: apply };
  for (const target of [...new Set(candidates)]) {
    if (!fs.existsSync(target)) continue;
    const reason = protectionReason(target, protect);
    if (reason) { plan.keep.push({ path: target, reason }); continue; }
    plan.remove.push({ path: target, bytes: sizeOf(target) });
  }
  if (apply) for (const item of plan.remove) fs.rmSync(item.path, { recursive: true, force: true });
  return plan;
}

module.exports = { DISPOSABLE, PROTECTED_RULES, protectionReason, cleanup, REPO, TMP };
