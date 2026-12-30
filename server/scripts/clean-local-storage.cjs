#!/usr/bin/env node
// Free local disk safely. Dry run by default: it lists what it would remove and what it
// protects, and deletes nothing.
//
//   node scripts/clean-local-storage.cjs                 # dry run of the built-in caches
//   node scripts/clean-local-storage.cjs --path <dir>    # also consider a folder you name
//   node scripts/clean-local-storage.cjs --protect <dir> # add your own exclusion
//   node scripts/clean-local-storage.cjs --apply         # actually delete the listed items
//
// Never removed, even if named: QA media (vowlink-qa-media-*), QA session files, database
// folders (vowlink-replica-*, anything with mongod.lock or WiredTiger), backups, uploads,
// .env files, .git, client/public, source code, or anything outside the repo and temp folder.
const { cleanup } = require("./lib/storageCleanup.cjs");

const args = process.argv.slice(2);
const take = (flag) => args.flatMap((arg, i) => (arg === flag && args[i + 1] ? [args[i + 1]] : []));
const apply = args.includes("--apply");
if (apply && args.includes("--dry-run")) { console.error("Choose either --dry-run or --apply."); process.exit(1); }
const plan = cleanup({ paths: take("--path"), protect: take("--protect"), apply, includeDefaults: !args.includes("--only-paths") });
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

console.log(apply ? "Removed:" : "Dry run. Would remove (nothing deleted; add --apply to delete):");
if (!plan.remove.length) console.log("  nothing");
for (const item of plan.remove) console.log(`  ${item.path}  (${mb(item.bytes)})`);
console.log(`Total: ${mb(plan.remove.reduce((sum, item) => sum + item.bytes, 0))}`);
if (plan.keep.length) {
  console.log("Protected, left in place:");
  for (const item of plan.keep) console.log(`  ${item.path}  (${item.reason})`);
}
