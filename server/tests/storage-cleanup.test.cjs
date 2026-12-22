const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { cleanup, protectionReason } = require("../scripts/lib/storageCleanup.cjs");

describe("local storage cleanup safeguards", () => {
  let root;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "vl-clean-test-")); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
  const make = (rel, file = "x.bin") => { const dir = path.join(root, rel); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, file), "data"); return dir; };

  test("a dry run deletes nothing", () => {
    const cache = make("old-cache");
    const plan = cleanup({ paths: [cache], includeDefaults: false });
    expect(plan.remove.map((item) => item.path)).toEqual([cache]);
    expect(plan.applied).toBe(false);
    expect(fs.existsSync(cache)).toBe(true);
  });

  test("apply removes only unprotected items", () => {
    const cache = make("old-cache");
    const media = make("vowlink-qa-media-5167", "photo.webp");
    const plan = cleanup({ paths: [cache, media], includeDefaults: false, apply: true });
    expect(fs.existsSync(cache)).toBe(false);
    expect(fs.existsSync(media)).toBe(true);
    expect(plan.keep[0].reason).toMatch(/application media/);
  });

  test("media, databases, backups, session files and parents of them are protected", () => {
    expect(protectionReason(make("vowlink-qa-media-5300"))).toMatch(/application media/);
    expect(protectionReason(make(".vowlink-qa/5167/media"))).toMatch(/persistent QA/);
    expect(protectionReason(make("vowlink-replica-abc"))).toMatch(/database/);
    expect(protectionReason(make("anything", "mongod.lock"))).toMatch(/database/);
    expect(protectionReason(make("qa-backup-n19c"))).toMatch(/backup/);
    const session = path.join(root, "vowlink-qa-session-5167.json"); fs.writeFileSync(session, "{}");
    expect(protectionReason(session)).toMatch(/session/);
    // The parent folder holds protected items, so it cannot be removed as a whole.
    expect(protectionReason(root)).toMatch(/contains/);
  });

  test("explicit exclusions and paths outside the repo and temp are refused", () => {
    const mine = make("keep-me");
    expect(protectionReason(mine, [mine])).toMatch(/--protect/);
    expect(protectionReason(os.homedir())).toBeTruthy();
    expect(protectionReason(os.tmpdir())).toMatch(/root/);
  });
});
