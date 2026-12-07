import type { AdminUser } from "@smart-bet/contracts";
import { describe, expect, it } from "vitest";
import { actionsFor, lastDayOf } from "./view.ts";

const row = (fields: Partial<AdminUser>): AdminUser => ({
  id: "u1",
  email: "ann@example.com",
  role: "user",
  accessUntil: "2026-12-11T00:00:00.000Z",
  status: "active",
  expiresAt: null,
  invitedBy: "admin@example.com",
  createdAt: "2026-12-01T10:00:00.000Z",
  ...fields,
});

describe("actionsFor", () => {
  it.each([
    [{ status: "active" }, ["setLastDay", "endAccess"]],
    [{ status: "accessEnded" }, ["setLastDay"]],
    [{ status: "invited" }, ["resend"]],
    [{ status: "expired" }, ["resend"]],
    [{ role: "admin", status: "active", accessUntil: null }, []],
    [{ role: "admin", status: "invited", accessUntil: null }, []],
  ] as const)("%j → %j", (fields, actions) => {
    expect(actionsFor(row(fields))).toEqual(actions);
  });
});

describe("lastDayOf", () => {
  it("is the day before the stored instant, in UTC", () => {
    expect(lastDayOf(row({}))).toBe("2026-12-10");
  });

  it("names an admin's access permanent and a missing date as none", () => {
    expect(lastDayOf(row({ role: "admin", accessUntil: null }))).toBe("permanent");
    expect(lastDayOf(row({ accessUntil: null }))).toBe("none");
  });
});
