import { features } from "@smart-bet/contracts";
import { describe, expect, it } from "vitest";
import { applyChange, decide, statusOf } from "./entitlement.ts";

const now = new Date("2026-12-07T12:00:00Z");
const until = new Date("2027-01-01T00:00:00Z");
const user = { permanent: false, accessUntil: until };
const admin = { permanent: true, accessUntil: null };

describe("decide", () => {
  it.each(features)("opens %s before the access-until date", (feature) => {
    expect(decide(user, feature, now)).toEqual({ ok: true });
  });

  it("refuses at and after the access-until date", () => {
    expect(decide(user, "data", until)).toEqual({ ok: false, reason: "expired" });
    expect(decide(user, "data", new Date("2027-06-01T00:00:00Z"))).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it("refuses a user who was never given a date", () => {
    expect(decide({ permanent: false, accessUntil: null }, "data", now).ok).toBe(false);
  });

  it("never expires an admin", () => {
    expect(decide(admin, "data", new Date("2100-01-01T00:00:00Z"))).toEqual({ ok: true });
  });
});

describe("applyChange", () => {
  it("sets a future date, earlier or later than the current one", () => {
    const later = new Date("2027-03-01T00:00:00Z");
    const earlier = new Date("2026-12-10T00:00:00Z");
    expect(applyChange(user, { kind: "until", until: later }, now)).toEqual({
      ok: true,
      accessUntil: later,
    });
    expect(applyChange(user, { kind: "until", until: earlier }, now)).toEqual({
      ok: true,
      accessUntil: earlier,
    });
  });

  it("gives back ended access with a future date", () => {
    const ended = { permanent: false, accessUntil: new Date("2026-12-01T00:00:00Z") };
    expect(applyChange(ended, { kind: "until", until }, now)).toEqual({
      ok: true,
      accessUntil: until,
    });
  });

  it("refuses a date that has passed", () => {
    expect(applyChange(user, { kind: "until", until: now }, now)).toEqual({
      ok: false,
      problem: "inPast",
    });
  });

  it("ends access now", () => {
    expect(applyChange(user, { kind: "end" }, now)).toEqual({ ok: true, accessUntil: now });
  });

  it("refuses to end access that has already ended", () => {
    const ended = { permanent: false, accessUntil: now };
    expect(applyChange(ended, { kind: "end" }, now)).toEqual({
      ok: false,
      problem: "alreadyEnded",
    });
  });

  it("refuses any change to an admin", () => {
    expect(applyChange(admin, { kind: "end" }, now)).toEqual({ ok: false, problem: "permanent" });
    expect(applyChange(admin, { kind: "until", until }, now)).toEqual({
      ok: false,
      problem: "permanent",
    });
  });
});

describe("statusOf", () => {
  it("calls an unused invite invited until its link expires, whatever its access date", () => {
    const expiresAt = new Date("2026-12-14T12:00:00Z");
    const invite = { kind: "invite", expiresAt, ...user } as const;
    expect(statusOf(invite, now)).toBe("invited");
    expect(statusOf(invite, new Date(expiresAt.getTime() - 1))).toBe("invited");
    expect(statusOf(invite, expiresAt)).toBe("expired");
    expect(statusOf({ ...invite, accessUntil: now }, now)).toBe("invited");
  });

  it("keeps a user active until the access-until instant, and ended from it on", () => {
    expect(statusOf({ kind: "user", blocked: false, ...user }, new Date(until.getTime() - 1))).toBe(
      "active",
    );
    expect(statusOf({ kind: "user", blocked: false, ...user }, until)).toBe("accessEnded");
  });

  it("counts a user without a date as ended, and an admin as active", () => {
    expect(
      statusOf({ kind: "user", blocked: false, permanent: false, accessUntil: null }, now),
    ).toBe("accessEnded");
    expect(
      statusOf({ kind: "user", blocked: false, ...admin }, new Date("2100-01-01T00:00:00Z")),
    ).toBe("active");
  });

  it("calls a blocked account blocked, with or without access", () => {
    const blocked = { kind: "user", blocked: true } as const;
    expect(statusOf({ ...blocked, ...user }, now)).toBe("blocked");
    expect(statusOf({ ...blocked, ...user }, until)).toBe("blocked");
    expect(statusOf({ ...blocked, ...admin }, now)).toBe("blocked");
  });
});
