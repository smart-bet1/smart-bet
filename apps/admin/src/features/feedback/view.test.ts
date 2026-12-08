import type { FeedbackReport } from "@smart-bet/contracts";
import { describe, expect, it } from "vitest";
import {
  authorOf,
  categoryOf,
  excerptOf,
  feedbackSearchFrom,
  filtersOf,
  filtersText,
  nextStatuses,
  pageLinkOf,
  refreshesAfter,
} from "./view.ts";

const report = (overrides: Partial<FeedbackReport> = {}): FeedbackReport => ({
  id: "0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  createdAt: "2026-12-07T12:00:01.000Z",
  status: "new",
  category: "bug",
  text: "Фильтр сбрасывается",
  author: { id: "u1", email: "ann@example.com" },
  context: {
    url: "/matches?sport=football&league=epl",
    webUrl: "https://smartbet.example/matches?sport=football&league=epl",
    filters: { sport: "football", league: ["epl"] },
    theme: "dark",
    appVersion: "0.0.0",
    clientTime: "2026-12-07T12:00:00.000Z",
    truncated: false,
  },
  ...overrides,
});

const withLink = (webUrl: string | null) => report({ context: { ...report().context, webUrl } });

describe("feedbackSearchFrom and filtersOf", () => {
  it("keeps single, non-empty values of the known keys, and drops the page for links", () => {
    const search = feedbackSearchFrom({
      status: " done ",
      category: ["bug", "idea"],
      cursor: "c",
      other: "x",
    });
    expect(search).toEqual({ status: "done", cursor: "c" });
    expect(filtersOf(search)).toEqual({ status: "done" });
  });
});

describe("pageLinkOf", () => {
  it("links the reported page with its filters, as the API built it", () => {
    expect(pageLinkOf(report())).toBe("https://smartbet.example/matches?sport=football&league=epl");
  });

  it.each([null, "javascript:alert(1)", "data:text/html,x", "/matches", "not a url"])(
    "links nothing for %j",
    (webUrl) => {
      expect(pageLinkOf(withLink(webUrl))).toBeNull();
    },
  );
});

describe("authorOf and categoryOf", () => {
  it("shows the email, or the raw ID once the account is gone", () => {
    expect(authorOf(report())).toEqual({ kind: "account", name: "ann@example.com" });
    expect(authorOf(report({ author: { id: "u9", email: null } }))).toEqual({
      kind: "gone",
      name: "u9",
    });
  });

  it("calls a report without a category `none`", () => {
    expect(categoryOf(report({ category: null }))).toBe("none");
    expect(categoryOf(report())).toBe("bug");
  });
});

describe("excerptOf and filtersText", () => {
  it("puts the text on one line and cuts it", () => {
    expect(excerptOf("  a\n\nb  ")).toBe("a b");
    const long = excerptOf("я".repeat(500));
    expect(long).toHaveLength(140);
    expect(long.endsWith("…")).toBe(true);
  });

  it("shows the filters as indented JSON", () => {
    expect(filtersText(report())).toBe(
      JSON.stringify({ sport: "football", league: ["epl"] }, null, 2),
    );
  });
});

describe("nextStatuses and refreshesAfter", () => {
  it("offers every other status, reopening included", () => {
    expect(nextStatuses("new")).toEqual(["in_progress", "done"]);
    expect(nextStatuses("done")).toEqual(["new", "in_progress"]);
  });

  it("reads the report again after a change or a stale refusal only", () => {
    expect(refreshesAfter({ ok: true, status: "done" })).toBe(true);
    for (const error of ["statusUnchanged", "statusConflict", "notFound"] as const)
      expect(refreshesAfter({ ok: false, error })).toBe(true);
    for (const error of ["invalid", "forbidden", "unavailable"] as const)
      expect(refreshesAfter({ ok: false, error })).toBe(false);
  });
});
