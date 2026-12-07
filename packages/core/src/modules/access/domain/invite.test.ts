import { describe, expect, it } from "vitest";
import {
  accessUntilProblem,
  canRegisterWith,
  type Invite,
  inviteExpiresAt,
  normalizeEmail,
} from "./invite.ts";

const now = new Date("2026-12-07T12:00:00Z");
const invite: Invite = {
  id: "i1",
  email: "ann@example.com",
  role: "user",
  expiresAt: new Date("2026-12-08T12:00:00Z"),
  usedAt: null,
  accessUntil: new Date("2027-01-01T00:00:00Z"),
};

describe("canRegisterWith", () => {
  it("accepts the invited address before expiry, in any letter case", () => {
    expect(canRegisterWith(invite, " Ann@Example.com ", now)).toBe(true);
  });

  it("rejects another address", () => {
    expect(canRegisterWith(invite, "bob@example.com", now)).toBe(false);
  });

  it("rejects a used invite", () => {
    expect(canRegisterWith({ ...invite, usedAt: now }, invite.email, now)).toBe(false);
  });

  it("rejects an invite at and after its expiry", () => {
    expect(canRegisterWith(invite, invite.email, invite.expiresAt)).toBe(false);
    expect(canRegisterWith(invite, invite.email, new Date("2026-12-09T00:00:00Z"))).toBe(false);
  });
});

describe("inviteExpiresAt", () => {
  it("adds the lifetime in seconds", () => {
    expect(inviteExpiresAt(now, 3600)).toEqual(new Date("2026-12-07T13:00:00Z"));
  });
});

describe("normalizeEmail", () => {
  it("trims and lower-cases", () => {
    expect(normalizeEmail("  A@B.Com ")).toBe("a@b.com");
  });
});

describe("accessUntilProblem", () => {
  it("requires a future date for a user", () => {
    expect(accessUntilProblem("user", new Date("2026-12-08T00:00:00Z"), now)).toBeNull();
    expect(accessUntilProblem("user", null, now)).toBe("required");
    expect(accessUntilProblem("user", now, now)).toBe("inPast");
  });

  it("takes no date for an admin, whose access never ends", () => {
    expect(accessUntilProblem("admin", null, now)).toBeNull();
    expect(accessUntilProblem("admin", new Date("2027-01-01T00:00:00Z"), now)).toBe("notAllowed");
  });
});
