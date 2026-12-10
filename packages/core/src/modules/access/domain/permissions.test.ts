import { describe, expect, it } from "vitest";
import { hasPermission, isRole, permissions } from "./permissions.ts";

describe("hasPermission", () => {
  it("grants an admin every permission", () => {
    for (const permission of permissions) expect(hasPermission("admin", permission)).toBe(true);
  });

  it.each([
    "users.invite",
    "users.read",
    "users.manageAccess",
    "users.block",
    "audit.read",
    "feedback.read",
    "feedback.manage",
  ] as const)("does not give a user %s", (permission) => {
    expect(hasPermission("user", permission)).toBe(false);
  });

  it("gives only an admin access that never ends", () => {
    expect(hasPermission("admin", "access.permanent")).toBe(true);
    expect(hasPermission("user", "access.permanent")).toBe(false);
  });

  it("lets a user send feedback", () => {
    expect(hasPermission("user", "feedback.create")).toBe(true);
  });

  it("lets a user and an admin read the product's data", () => {
    expect(hasPermission("user", "data.read")).toBe(true);
    expect(hasPermission("admin", "data.read")).toBe(true);
  });

  it("lets only an admin into the admin app", () => {
    expect(hasPermission("admin", "admin.access")).toBe(true);
    expect(hasPermission("user", "admin.access")).toBe(false);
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
