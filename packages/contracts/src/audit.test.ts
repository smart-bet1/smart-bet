import { describe, expect, it } from "vitest";
import { auditCursor, auditCursorSchema, auditQuerySchema, isAuditAction } from "./audit.ts";

const ID = "0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";

describe("auditCursorSchema", () => {
  it("reads back what auditCursor wrote", () => {
    const record = { at: "2026-12-07T12:00:00.123Z", id: ID };
    expect(auditCursorSchema.parse(auditCursor(record))).toEqual({
      at: new Date(record.at),
      id: ID,
    });
  });

  it.each([
    "",
    "x",
    `2026-12-07T12:00:00Z_${ID}`,
    "2026-12-07T12:00:00.000Z_not-a-uuid",
    `2026-13-40T12:00:00.000Z_${ID}`,
  ])("refuses %j", (value) => {
    expect(auditCursorSchema.safeParse(value).success).toBe(false);
  });
});

describe("auditQuerySchema", () => {
  it("takes every filter at once", () => {
    const query = {
      action: "user.blocked",
      actor: " Boss@Example.com ",
      target: "u1",
      from: "2026-12-01",
      to: "2026-12-01",
      limit: "10",
    };
    expect(auditQuerySchema.parse(query)).toEqual({
      ...query,
      actor: "Boss@Example.com",
      limit: 10,
    });
  });

  it.each([
    { action: "user.deleted" },
    { actor: "   " },
    { from: "2026-12-02", to: "2026-12-01" },
    { from: "2026-02-30" },
    { limit: "0" },
    { limit: "101" },
  ])("refuses %j", (query) => {
    expect(auditQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe("isAuditAction", () => {
  it("knows the written actions only", () => {
    expect(isAuditAction("invite.used")).toBe(true);
    expect(isAuditAction("flag.changed")).toBe(false);
  });
});
