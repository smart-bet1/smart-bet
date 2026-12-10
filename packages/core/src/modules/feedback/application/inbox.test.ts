import { describe, expect, it } from "vitest";
import { Refusal } from "../../../platform/errors/index.ts";
import {
  changeFeedbackStatus,
  FeedbackStatusRefused,
  getFeedback,
  listFeedback,
  webLinkOf,
} from "./inbox.ts";
import type { FeedbackAuditEntry, FeedbackListing, FeedbackStore } from "./ports.ts";

const WEB = "https://smartbet.example";

const report = (overrides: Partial<FeedbackListing> = {}): FeedbackListing => ({
  id: "f1",
  authorId: "u1",
  authorEmail: "ann@example.com",
  text: "Фильтр сбрасывается",
  category: "bug",
  status: "new",
  url: "/matches?sport=football&league=epl",
  filters: { sport: "football" },
  theme: "dark",
  appVersion: "0.0.0+abc1234",
  truncated: false,
  clientTime: new Date("2026-12-07T12:00:00Z"),
  createdAt: new Date("2026-12-07T12:00:01Z"),
  ...overrides,
});

function memoryStore(rows: FeedbackListing[], options: { loseRace?: boolean } = {}) {
  const audit: FeedbackAuditEntry[] = [];
  const store: FeedbackStore = {
    create: async () => ({ id: "new" }),
    list: async ({ limit }) => rows.slice(0, limit),
    findById: async (id) => rows.find((row) => row.id === id) ?? null,
    setStatus: async (id, before, after, entry) => {
      const row = rows.find((r) => r.id === id);
      if (options.loseRace || !row || row.status !== before) return false;
      row.status = after;
      audit.push(entry);
      return true;
    },
  };
  return { store, audit };
}

describe("webLinkOf", () => {
  it("puts the stored path and its filters on the web origin", () => {
    expect(webLinkOf(WEB, "/matches?sport=football&league=epl&odds=1.5")).toBe(
      "https://smartbet.example/matches?sport=football&league=epl&odds=1.5",
    );
    expect(webLinkOf(`${WEB}/`, "/")).toBe("https://smartbet.example/");
  });

  it.each([
    "https://evil.example/matches",
    "//evil.example/matches",
    "/\\evil.example/matches",
    "/\t/evil.example",
    "javascript:alert(1)",
    "matches?sport=football",
    "",
  ])("never links a stored %j anywhere else", (url) => {
    expect(webLinkOf(WEB, url)).toBeNull();
  });

  it.each([
    ["/%2F%2Fevil.example", "https://smartbet.example/%2F%2Fevil.example"],
    ["/..//evil.example", "https://smartbet.example//evil.example"],
  ])("keeps %j a path on the web origin", (url, link) => {
    expect(webLinkOf(WEB, url)).toBe(link);
  });
});

describe("listFeedback", () => {
  it("returns a page with links, and whether more follow", async () => {
    const { store } = memoryStore([report({ id: "a" }), report({ id: "b" })]);
    const page = await listFeedback({ store, webOrigin: WEB }, { filter: {}, limit: 1 });
    expect(page.more).toBe(true);
    expect(page.reports).toEqual([
      expect.objectContaining({
        id: "a",
        webUrl: "https://smartbet.example/matches?sport=football&league=epl",
      }),
    ]);
  });
});

describe("getFeedback", () => {
  it("returns null for an unknown ID, and no link for a stored foreign URL", async () => {
    const { store } = memoryStore([report({ url: "//evil.example/x" })]);
    expect(await getFeedback({ store, webOrigin: WEB }, "nope")).toBeNull();
    expect(await getFeedback({ store, webOrigin: WEB }, "f1")).toMatchObject({ webUrl: null });
  });
});

describe("changeFeedbackStatus", () => {
  it.each([
    ["new", "in_progress"],
    ["in_progress", "done"],
    ["done", "new"],
    ["done", "in_progress"],
    ["new", "done"],
  ] as const)("moves %s to %s and audits it", async (from, to) => {
    const { store, audit } = memoryStore([report({ status: from })]);
    const input = { id: "f1", from, status: to, actorId: "a1" };
    const changed = await changeFeedbackStatus({ store }, input);
    expect(changed).toEqual({ id: "f1", status: to });
    expect(audit).toEqual([
      {
        actorId: "a1",
        action: "feedback.status_changed",
        targetType: "feedback",
        targetId: "f1",
        before: { status: from },
        after: { status: to },
      },
    ]);
  });

  it.each([
    [
      "the status it already has, from a current page",
      [report({ status: "done" })],
      "done",
      "done",
      {},
      "unchanged",
    ],
    [
      "a stale page asking for the status the report now has",
      [report({ status: "done" })],
      "new",
      "done",
      {},
      "conflict",
    ],
    ["an unknown report", [], "new", "done", {}, "notFound"],
    [
      "a stale page asking for another status",
      [report({ status: "in_progress" })],
      "new",
      "done",
      {},
      "conflict",
    ],
    ["a change that lost a race", [report()], "new", "done", { loseRace: true }, "conflict"],
  ] as const)("refuses %s, writing nothing", async (_, rows, from, status, options, problem) => {
    const { store, audit } = memoryStore([...rows], options);
    const change = changeFeedbackStatus({ store }, { id: "f1", from, status, actorId: "a1" });
    await expect(change).rejects.toThrow(FeedbackStatusRefused);
    await expect(change).rejects.toBeInstanceOf(Refusal);
    await expect(change).rejects.toMatchObject({ problem });
    expect(audit).toEqual([]);
  });
});
