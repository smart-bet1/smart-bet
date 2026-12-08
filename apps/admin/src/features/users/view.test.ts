import type { AdminUser } from "@smart-bet/contracts";
import { describe, expect, it } from "vitest";
import { actionsFor, isInvite, lastDayOf, rowKey, todayUtc } from "./view.ts";

const row = (fields: Partial<AdminUser>): AdminUser => ({
  id: "u1",
  email: "ann@example.com",
  role: "user",
  accessUntil: "2026-12-11T00:00:00.000Z",
  status: "active",
  expiresAt: null,
  invitedBy: "admin@example.com",
  createdAt: "2026-12-01T10:00:00.000Z",
  blockedAt: null,
  lastSignInAt: null,
  ...fields,
});

describe("actionsFor", () => {
  it.each([
    [{ status: "active" }, ["setLastDay", "endAccess", "block"]],
    [{ status: "accessEnded" }, ["setLastDay", "block"]],
    [{ status: "blocked", blockedAt: "2026-12-07T12:00:00.000Z" }, ["setLastDay", "unblock"]],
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

describe("isInvite", () => {
  it.each([
    ["invited", true],
    ["expired", true],
    ["active", false],
    ["accessEnded", false],
    ["blocked", false],
  ] as const)("%s → %s", (status, expected) => {
    expect(isInvite(row({ status }))).toBe(expected);
  });
});

describe("rowKey", () => {
  it("tells an account from an invite with the same ID, whatever its status", () => {
    expect(rowKey(row({ status: "active" }))).toBe("user:u1");
    expect(rowKey(row({ status: "accessEnded" }))).toBe("user:u1");
    expect(rowKey(row({ status: "blocked" }))).toBe("user:u1");
    expect(rowKey(row({ status: "invited" }))).toBe("invite:u1");
    expect(rowKey(row({ status: "expired" }))).toBe("invite:u1");
  });
});

describe("todayUtc", () => {
  it("is the UTC day, not the server's", () => {
    expect(todayUtc(new Date("2026-12-07T23:30:00-03:00"))).toBe("2026-12-08");
  });
});
