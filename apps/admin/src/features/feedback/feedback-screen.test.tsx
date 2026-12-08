import type { FeedbackReport } from "@smart-bet/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../messages/ru.json" with { type: "json" };

// Real catalogue text, so the test shows what an admin reads.
const lookup =
  (namespace: string) =>
  (key: string, values: Record<string, string> = {}) => {
    const path = `${namespace}.${key}`.split(".");
    const found = path.reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      messages,
    );
    if (typeof found !== "string") throw new Error(`No message ${path.join(".")}`);
    return found.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
  };
vi.mock("next-intl", async (original) => ({
  ...(await original<typeof import("next-intl")>()),
  useTranslations: lookup,
}));

const { FeedbackScreen } = await import("./feedback-screen.tsx");
const { Feedback } = messages;

const report = (id: string, overrides: Partial<FeedbackReport> = {}): FeedbackReport => ({
  id,
  createdAt: "2026-12-07T12:00:01.000Z",
  status: "new",
  category: "bug",
  text: "Фильтр по лиге сбрасывается",
  author: { id: "u1", email: "ann@example.com" },
  context: {
    url: "/matches?sport=football",
    webUrl: "http://localhost:3000/matches?sport=football",
    filters: {},
    theme: "dark",
    appVersion: "0.0.0",
    clientTime: "2026-12-07T12:00:00.000Z",
    truncated: false,
  },
  ...overrides,
});

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const reports = [
  report(A),
  report(B, {
    status: "in_progress",
    category: null,
    author: { id: "gone-id", email: null },
    context: { ...report(B).context, truncated: true },
  }),
];

const gridRows = (html: string) => html.split("<tr").filter((tr) => tr.includes("<td"));
const html = renderToStaticMarkup(<FeedbackScreen reports={reports} search={{}} />);
const [first = "", second = ""] = gridRows(html);

describe("the feedback inbox", () => {
  it("shows each report with its time in UTC, status, category, author and page", () => {
    expect(first).toContain("07.12.2026");
    expect(first).toContain(Feedback.statuses.new);
    expect(first).toContain(Feedback.categories.bug);
    expect(first).toContain("ann@example.com");
    expect(first).toContain("/matches?sport=football");
    expect(first).toContain(`href="/feedback/${A}"`);
    expect(first).not.toContain(Feedback.truncated);
  });

  it("marks a cut context, a report without a category and an author who is gone", () => {
    expect(second).toContain(Feedback.statuses.in_progress);
    expect(second).toContain(Feedback.categories.none);
    expect(second).toContain(Feedback.truncated);
    expect(second).toContain("gone-id (учётной записи больше нет)");
  });

  it("offers every status and category as a filter, keeping the chosen ones", () => {
    const filtered = renderToStaticMarkup(
      <FeedbackScreen reports={[]} search={{ status: "done", category: "none" }} />,
    );
    for (const value of ["new", "in_progress", "done", "bug", "idea", "data", "none"])
      expect(filtered).toContain(`value="${value}"`);
    expect(filtered).toMatch(/<option(?=[^>]*value="done")(?=[^>]*selected="")/);
    expect(filtered).toMatch(/<option(?=[^>]*value="none")(?=[^>]*selected="")/);
    expect(filtered).toContain(Feedback.list.empty);
  });

  it("shows no grid when the list could not be read", () => {
    const failed = renderToStaticMarkup(<FeedbackScreen reports={null} search={{}} />);
    expect(failed).not.toContain("<table");
  });
});
