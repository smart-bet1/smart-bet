import { describe, expect, it } from "vitest";
import { listAudit } from "./audit.ts";
import type { AuditListing, AuditLog } from "./ports.ts";

const record = (id: string): AuditListing => ({
  id,
  at: new Date("2026-12-07T12:00:00Z"),
  actorId: null,
  actorEmail: null,
  action: "user.blocked",
  targetType: "user",
  targetId: "ann",
  targetEmail: null,
  before: { blockedAt: null },
  after: { blockedAt: "2026-12-07T12:00:00.000Z" },
});

/** A log that records what it was asked and answers `count` records. */
const spyLog = (count: number) => {
  const asked: Parameters<AuditLog["list"]>[0][] = [];
  const log: AuditLog = {
    list: async (query) => {
      asked.push(query);
      return Array.from({ length: Math.min(count, query.limit) }, (_, i) => record(`r${i}`));
    },
  };
  return { log, asked };
};

describe("listAudit", () => {
  it("asks for one record more than the page holds, to know whether more follow", async () => {
    const { log, asked } = spyLog(3);
    const page = await listAudit({ log }, { search: {}, limit: 2 });
    expect(asked[0]?.limit).toBe(3);
    expect(page.records.map((r) => r.id)).toEqual(["r0", "r1"]);
    expect(page.more).toBe(true);
  });

  it("says no more follow on the last page", async () => {
    const { log } = spyLog(2);
    expect((await listAudit({ log }, { search: {}, limit: 2 })).more).toBe(false);
  });

  it("turns UTC days into a range from the first day's start to the next day after the last", async () => {
    const { log, asked } = spyLog(0);
    await listAudit({ log }, { search: { from: "2026-12-01", to: "2026-12-07" }, limit: 10 });
    expect(asked[0]?.filter).toMatchObject({
      from: new Date("2026-12-01T00:00:00Z"),
      until: new Date("2026-12-08T00:00:00Z"),
    });
  });

  it("matches actor and target by exact ID or by normalized email", async () => {
    const { log, asked } = spyLog(0);
    const cursor = { at: new Date("2026-12-07T12:00:00Z"), id: "r9" };
    await listAudit(
      { log },
      {
        search: { action: "invite.used", actor: " Boss@Example.COM", target: "AbC1" },
        cursor,
        limit: 10,
      },
    );
    expect(asked[0]).toEqual({
      filter: {
        action: "invite.used",
        actor: { id: " Boss@Example.COM", email: "boss@example.com" },
        target: { id: "AbC1", email: "abc1" },
        from: undefined,
        until: undefined,
      },
      cursor,
      limit: 11,
    });
  });
});
