const { permissionsFor, can, isSuperAdmin, isAdmin, requirePermission } = require("../utils/adminAccess");

// Milestone 5: admin access comes only from stored roles on a platform account.
describe("admin roles and permissions", () => {
  const staff = (roles, extra = {}) => ({ role: "admin", adminRoles: roles, ...extra });
  test("customer accounts have no admin permissions, whatever their roles field says", () => {
    expect(permissionsFor({ role: "user", adminRoles: ["super_admin"] })).toEqual([]);
    expect(isAdmin({ role: "user" })).toBe(false);
  });
  test("a platform account with no roles has no access (the old email rule is gone)", () => {
    expect(permissionsFor({ role: "admin", email: "nwubachukwuemelie@gmail.com" })).toEqual([]);
  });
  test("suspended staff lose every permission", () => {
    expect(permissionsFor(staff(["super_admin"], { accountStatus: { state: "suspended" } }))).toEqual([]);
  });
  test("roles grant only their own permissions", () => {
    expect(isSuperAdmin(staff(["super_admin"]))).toBe(true);
    expect(can(staff(["support"]), "users.read")).toBe(true);
    expect(can(staff(["support"]), "users.manage")).toBe(false);
    expect(can(staff(["moderator"]), "moderation.manage")).toBe(true);
    expect(can(staff(["moderator"]), "payments.read")).toBe(false);
    expect(can(staff(["finance"]), "payments.review")).toBe(true);
    expect(can(staff(["finance"]), "roles.manage")).toBe(false);
    expect(permissionsFor(staff(["made_up"]))).toEqual([]);
  });
  test("unknown permissions are a programming error", () => {
    expect(() => requirePermission("everything")).toThrow();
  });
});
