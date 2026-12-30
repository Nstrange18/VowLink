// Local QA showcase data: database and media are backed up and restored together.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const qaData = require("../scripts/lib/qaData.cjs");

function fakeDb(initial) {
  const data = JSON.parse(JSON.stringify(initial));
  return {
    data,
    listCollections: () => ({ toArray: async () => Object.keys(data).map((name) => ({ name })) }),
    collection: (name) => ({
      find: () => ({ toArray: async () => (data[name] || []).map((doc) => ({ ...doc })) }),
      deleteMany: async () => { data[name] = []; },
      insertMany: async (docs) => { data[name] = [...(data[name] || []), ...docs]; },
    }),
  };
}

describe("persistent QA data", () => {
  let root;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "vowlink-qadata-test-")); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  test("keeps signing keys, carrying over the older key file once", () => {
    const legacy = path.join(root, "old-session.json");
    const keys = { jwt: "a".repeat(64), refresh: "b".repeat(64) };
    fs.writeFileSync(legacy, JSON.stringify(keys));
    const dirs = qaData.layout(path.join(root, "data"));
    expect(qaData.signingKeys(dirs, legacy)).toEqual(keys);
    fs.rmSync(legacy);
    expect(qaData.signingKeys(dirs, legacy)).toEqual(keys);
  });

  test("a backup holds the database and its media; a restore brings both back and is itself undoable", async () => {
    const dirs = qaData.layout(path.join(root, "data"));
    fs.writeFileSync(path.join(dirs.media, "photo.webp"), "pixels");
    const db = fakeDb({ users: [{ _id: 1, email: "a@example.test" }], eventworkspaces: [{ _id: 2, title: "Party" }] });
    const saved = await qaData.backup(db, dirs, "test");
    expect(saved.mediaFiles).toBe(1);
    expect(saved.collections).toEqual({ users: 1, eventworkspaces: 1 });
    // Something goes wrong: data changed and the photo deleted.
    db.data.users = []; fs.rmSync(path.join(dirs.media, "photo.webp"));
    const restored = await qaData.restore(db, dirs, saved.path);
    expect(restored.mediaCopied).toBe(1);
    expect(db.data.users).toHaveLength(1);
    expect(fs.readFileSync(path.join(dirs.media, "photo.webp"), "utf8")).toBe("pixels");
    // The state before the restore was backed up first.
    expect(fs.readdirSync(dirs.backups).some((name) => name.endsWith("before-restore"))).toBe(true);
  });

  test("importing media never overwrites a file that is already there", () => {
    const dirs = qaData.layout(path.join(root, "data"));
    const from = path.join(root, "old-media"); fs.mkdirSync(from);
    fs.writeFileSync(path.join(from, "a.webp"), "old"); fs.writeFileSync(path.join(from, "b.webp"), "new");
    fs.writeFileSync(path.join(dirs.media, "a.webp"), "current");
    expect(qaData.importMedia(dirs, from)).toBe(1);
    expect(fs.readFileSync(path.join(dirs.media, "a.webp"), "utf8")).toBe("current");
  });
});
