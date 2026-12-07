import { describe, expect, it } from "vitest";
import { hasPermission, isRole, permissions } from "./permissions.ts";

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
