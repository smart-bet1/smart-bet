import { describe, expect, it } from "vitest";
import { inviteRequestSchema, inviteResponseSchema } from "./invites.ts";

describe("inviteRequestSchema", () => {
  it("reads the last day with access as the start of the next UTC day", () => {
    expect(
      inviteRequestSchema.parse({ email: "tester@example.com", accessUntil: "2026-12-31" }),
    ).toEqual({ email: "tester@example.com", accessUntil: new Date("2027-01-01T00:00:00Z") });
  });

  it.each([
    ["a malformed email", { email: "nope", accessUntil: "2026-12-31" }],
    ["a missing date", { email: "tester@example.com" }],
  ])("refuses %s", (_name, body) => {
    expect(inviteRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("inviteResponseSchema", () => {
  it("carries instants as ISO strings, and no date for a permanent role", () => {
    const body = {
      id: "i1",
      email: "tester@example.com",
      expiresAt: "2026-12-14T12:00:00.000Z",
      accessUntil: null,
    };
    expect(inviteResponseSchema.parse(body)).toEqual(body);
  });
});
