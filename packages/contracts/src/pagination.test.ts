import { describe, expect, it } from "vitest";
import { USERS_PAGE_DEFAULT, usersCursor, usersQuerySchema } from "./admin.ts";
import { AUDIT_PAGE_DEFAULT, auditCursor, auditQuerySchema } from "./audit.ts";
import { FEEDBACK_PAGE_DEFAULT, feedbackCursor, feedbackQuerySchema } from "./feedback.ts";

const instant = "2026-12-08T00:00:00.000Z";
const date = new Date(instant);
const uuid = "01234567-89ab-4def-8123-456789abcdef";

describe("admin keyset pagination contracts", () => {
  it("round-trips a user cursor without truncating underscores in the ID", () => {
    const id = "account_with-underscores";
    const cursor = usersCursor({ createdAt: instant, id });
    expect(cursor).toBe(`${instant}_${id}`);
    expect(usersQuerySchema.parse({ cursor })).toEqual({ cursor: { createdAt: date, id } });
    expect(usersQuerySchema.safeParse({ cursor: `${instant}_${"x".repeat(101)}` }).success).toBe(
      false,
    );
  });

  it("preserves the audit and feedback timestamp keys and their lowercase UUID requirement", () => {
    const audit = auditCursor({ at: instant, id: uuid });
    const feedback = feedbackCursor({ createdAt: instant, id: uuid });
    expect(audit).toBe(`${instant}_${uuid}`);
    expect(feedback).toBe(audit);
    expect(auditQuerySchema.parse({ cursor: audit }).cursor).toEqual({ at: date, id: uuid });
    expect(feedbackQuerySchema.parse({ cursor: feedback }).cursor).toEqual({
      createdAt: date,
      id: uuid,
    });
    for (const schema of [auditQuerySchema, feedbackQuerySchema]) {
      expect(schema.safeParse({ cursor: `${instant}_account_id` }).success).toBe(false);
      expect(schema.safeParse({ cursor: `${instant}_${uuid.toUpperCase()}` }).success).toBe(false);
    }
  });

  it.each([
    ["users", usersQuerySchema, USERS_PAGE_DEFAULT],
    ["audit", auditQuerySchema, AUDIT_PAGE_DEFAULT],
    ["feedback", feedbackQuerySchema, FEEDBACK_PAGE_DEFAULT],
  ])("keeps %s query optionality, bounds and cursor validation", (_name, schema, defaultLimit) => {
    expect(defaultLimit).toBe(50);
    expect(schema.parse({})).toEqual({});
    expect(schema.parse({ limit: "1" }).limit).toBe(1);
    expect(schema.parse({ limit: "100" }).limit).toBe(100);
    for (const limit of ["0", "1.5", "101"]) {
      expect(schema.safeParse({ limit }).success).toBe(false);
    }
    expect(schema.safeParse({ cursor: `2026-13-08T00:00:00.000Z_${uuid}` }).success).toBe(false);
  });
});
