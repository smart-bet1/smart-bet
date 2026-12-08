import type { AuditRecord } from "@smart-bet/contracts";
import { describe, expect, it } from "vitest";
import {
  actorOf,
  auditSearchFrom,
  changesOf,
  filtersOf,
  knownAction,
  NO_VALUE,
  targetOf,
  timeOf,
} from "./view.ts";

const record = (fields: Partial<AuditRecord>): AuditRecord => ({
  id: "0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  at: "2026-12-07T12:00:00.000Z",
  actor: { id: "a1", email: "boss@example.com" },
  action: "access.changed",
  target: { type: "user", id: "u1", email: "ann@example.com" },
  before: { accessUntil: "2027-01-01T00:00:00.000Z" },
  after: { accessUntil: "2027-02-01T00:00:00.000Z" },
  ...fields,
});

describe("auditSearchFrom", () => {
  it("keeps single, non-empty values of the known keys", () => {
    expect(
      auditSearchFrom({
        action: "user.blocked",
        actor: "  boss@example.com ",
        target: "",
        from: ["2026-12-01", "2026-12-02"],
        to: undefined,
        other: "x",
      }),
    ).toEqual({ action: "user.blocked", actor: "boss@example.com" });
  });
});

describe("filtersOf", () => {
  it("drops the page", () => {
    expect(filtersOf({ cursor: "c", action: "user.blocked" })).toEqual({ action: "user.blocked" });
  });
});

describe("actorOf", () => {
  it("names an account by its email, or by its ID once it is gone", () => {
    expect(actorOf(record({}))).toEqual({ kind: "account", name: "boss@example.com" });
    expect(actorOf(record({ actor: { id: "a1", email: null } }))).toEqual({
      kind: "account",
      name: "a1",
    });
  });

  it("calls a missing actor the invitee on invite.used and the operator otherwise", () => {
    expect(actorOf(record({ actor: null, action: "invite.used" }))).toEqual({ kind: "invitee" });
    expect(actorOf(record({ actor: null, action: "access.ended" }))).toEqual({ kind: "operator" });
  });
});

describe("knownAction and targetOf", () => {
  it("know the written actions and target types, and leave others as they are", () => {
    expect(knownAction(record({}))).toBe("access.changed");
    expect(knownAction(record({ action: "flag.changed" }))).toBeNull();
    expect(targetOf(record({}))).toEqual({ type: "user", name: "ann@example.com" });
    expect(targetOf(record({ target: { type: "flag", id: "f1", email: null } }))).toEqual({
      type: null,
      name: "f1",
    });
  });
});

describe("timeOf", () => {
  it("shows an instant in UTC to the second", () => {
    expect(timeOf("2026-12-07T11:30:05.123Z")).toBe("07.12.2026, 11:30:05 UTC");
  });

  it("shows a value it cannot read as stored, instead of failing the page", () => {
    expect(timeOf("2026-02-30T00:00:00.000Z")).toBe("2026-02-30T00:00:00.000Z");
  });
});

describe("changesOf", () => {
  it("shows instants in UTC with the zone named", () => {
    expect(changesOf(record({}))).toEqual([
      {
        field: "accessUntil",
        before: "01.01.2027, 00:00:00 UTC",
        after: "01.02.2027, 00:00:00 UTC",
      },
    ]);
  });

  it("lists every field once, with no value where a side lacks it", () => {
    expect(
      changesOf(
        record({
          before: null,
          after: { role: "user", accessUntil: null, revokedInviteIds: "i1,i2", count: 2 },
        }),
      ),
    ).toEqual([
      { field: "role", before: NO_VALUE, after: "user" },
      { field: "accessUntil", before: NO_VALUE, after: NO_VALUE },
      { field: "revokedInviteIds", before: NO_VALUE, after: "i1,i2" },
      { field: "count", before: NO_VALUE, after: "2" },
    ]);
    expect(
      changesOf(record({ before: { usedAt: null }, after: { usedAt: null, x: true } })),
    ).toEqual([
      { field: "usedAt", before: NO_VALUE, after: NO_VALUE },
      { field: "x", before: NO_VALUE, after: "true" },
    ]);
  });
});
