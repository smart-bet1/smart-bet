import { describe, expect, it } from "vitest";
import { hasPermission, isRole, permissions, permissionsOf } from "./permissions.ts";

describe("hasPermission", () => {
  it("grants an admin every permission", () => {
    for (const permission of permissions) expect(hasPermission("admin", permission)).toBe(true);
  });

  it("does not let a user invite", () => {
    expect(hasPermission("user", "users.invite")).toBe(false);
  });

  it("gives only an admin access that never ends", () => {
    expect(hasPermission("admin", "access.permanent")).toBe(true);
    expect(hasPermission("user", "access.permanent")).toBe(false);
  });

  it("lets a user send feedback", () => {
    expect(hasPermission("user", "feedback.create")).toBe(true);
  });

  it("lets only an admin into the admin app", () => {
    expect(hasPermission("admin", "admin.access")).toBe(true);
    expect(hasPermission("user", "admin.access")).toBe(false);
  });
});

describe("permissionsOf", () => {
  it("lists what a role grants", () => {
    expect(permissionsOf("user")).toEqual(["account.read", "feedback.create"]);
    expect(permissionsOf("admin")).toEqual(permissions);
  });
});

describe("isRole", () => {
  it.each([
    ["user", true],
    ["admin", true],
    ["Admin", false],
    ["owner", false],
    [undefined, false],
  ])("%j → %s", (value, expected) => {
    expect(isRole(value)).toBe(expected);
  });
});
