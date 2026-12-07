const { assertReadOnlyUser, readOnly } = require("../scripts/lib/readOnlyDb.cjs");

const fakeDb = (privileges, users = [{ user: "u", db: "admin" }]) => ({
  admin: () => ({ command: async () => ({ authInfo: { authenticatedUsers: users, authenticatedUserPrivileges: privileges } }) }),
  collection: () => ({ find: () => "found", findOne: async () => ({ ok: 1 }), aggregate: (pipeline) => pipeline, insertOne: async () => {}, updateOne: async () => {}, deleteMany: async () => {} }),
});
const remote = "mongodb+srv://reader:x@cluster.example.net/vowlink";

test("a remote read-only user is accepted", async () => {
  await expect(assertReadOnlyUser(fakeDb([{ resource: { db: "vowlink" }, actions: ["find", "listCollections"] }]), remote)).resolves.toBeUndefined();
});
test.each([["insert"], ["update"], ["remove"], ["createIndex"], ["dropDatabase"]])("a remote user with %s is refused", async (action) => {
  await expect(assertReadOnlyUser(fakeDb([{ resource: { db: "vowlink" }, actions: ["find", action] }]), remote)).rejects.toThrow(/read-only database user/);
});
test("an unauthenticated remote connection is refused", async () => {
  await expect(assertReadOnlyUser(fakeDb([], []), remote)).rejects.toThrow(/read-only database user/);
});
test("a local database is allowed for testing", async () => {
  await expect(assertReadOnlyUser(fakeDb([{ actions: ["insert"] }], []), "mongodb://127.0.0.1:27027/vowlink_local")).resolves.toBeUndefined();
});
test("only read operations are reachable", async () => {
  const users = readOnly(fakeDb([])).collection("users");
  expect(users.find()).toBe("found");
  await expect(users.findOne()).resolves.toEqual({ ok: 1 });
  for (const write of ["insertOne", "updateOne", "deleteMany"]) expect(() => users[write]).toThrow(/not allowed/);
  expect(() => users.aggregate([{ $match: {} }, { $out: "copy" }])).toThrow(/output stages/);
  expect(() => users.aggregate([{ $merge: { into: "copy" } }])).toThrow(/output stages/);
  expect(users.aggregate([{ $match: {} }])).toEqual([{ $match: {} }]);
});
