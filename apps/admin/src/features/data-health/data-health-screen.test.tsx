import type { DataHealth, DataJobStatus } from "@smart-bet/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../messages/ru.json" with { type: "json" };
import { durationOf, issuesText, jobHealthOf } from "./view.ts";

// The screen with the real catalogue, so ICU numbers and plurals render as the admin sees them.
vi.mock("next-intl", async (original) => {
  const intl = await original<typeof import("next-intl")>();
  return {
    ...intl,
    useTranslations: (namespace: string) =>
      intl.createTranslator({ locale: "ru", messages, namespace: namespace as "DataHealth" }),
  };
});

const { DataHealthScreen } = await import("./data-health-screen.tsx");
const { DataHealth: text } = messages;

const job = (overrides: Partial<DataJobStatus>): DataJobStatus => ({
  name: "fixtures.import-collected-odds",
  registered: true,
  lastSuccess: null,
  lastFailure: null,
  nextRunAt: null,
  ...overrides,
});
const success = (at: string) => ({ at, durationMs: 1000 });
const failure = (at: string) => ({ at, durationMs: 1000, error: "boom" });

describe("jobHealthOf", () => {
  it.each([
    ["notRegistered", job({ registered: false, lastSuccess: success("2026-12-10T10:00:00.000Z") })],
    ["neverRan", job({})],
    ["ok", job({ lastSuccess: success("2026-12-10T10:00:00.000Z") })],
    ["failing", job({ lastFailure: failure("2026-12-10T10:00:00.000Z") })],
    [
      "failing",
      job({
        lastSuccess: success("2026-12-10T09:00:00.000Z"),
        lastFailure: failure("2026-12-10T10:00:00.000Z"),
      }),
    ],
    [
      "ok",
      job({
        lastSuccess: success("2026-12-10T11:00:00.000Z"),
        lastFailure: failure("2026-12-10T10:00:00.000Z"),
      }),
    ],
  ] as const)("is %s", (expected, input) => {
    expect(jobHealthOf(input)).toBe(expected);
  });
});

describe("durationOf", () => {
  it.each([
    [0, { unit: "ms", value: 0 }],
    [999, { unit: "ms", value: 999 }],
    [1000, { unit: "s", value: 1 }],
    [2549, { unit: "s", value: 2.5 }],
    [59_949, { unit: "s", value: 59.9 }],
    [60_000, { unit: "min", value: 1 }],
    [150_000, { unit: "min", value: 2.5 }],
    [10_800_000, { unit: "h", value: 3 }],
  ] as const)("reads %d ms as %j", (ms, expected) => {
    expect(durationOf(ms)).toEqual(expected);
  });
});

describe("issuesText", () => {
  it("shows issues as indented JSON, and nothing without them", () => {
    expect(issuesText([{ path: ["kickoff"] }])).toBe(
      '[\n  {\n    "path": [\n      "kickoff"\n    ]\n  }\n]',
    );
    expect(issuesText(null)).toBe("");
  });
});

const report = (overrides: Partial<DataHealth> = {}): DataHealth => ({
  asOf: "2026-12-10T12:00:00.000Z",
  todayFrom: "2026-12-10T00:00:00.000Z",
  jobs: [],
  counts: { fixtures: 1234, prices: 56789, results: 1200, fixturesToday: 12, resultsToday: 7 },
  imports: {
    today: { imported: 5, rejected: 2 },
    total: { imported: 3500, rejected: 41 },
    latestRefusals: [],
  },
  freshness: {
    newestImportAt: "2026-12-10T11:10:00.000Z",
    staleAfterSeconds: 10_800,
    stale: false,
  },
  ...overrides,
});
const render = (input: DataHealth) => renderToStaticMarkup(<DataHealthScreen report={input} />);
// Russian number formatting groups thousands with a no-break space.
const plain = (html: string) => html.replace(/[\u00a0\u202f]/g, " ");

describe("DataHealthScreen", () => {
  it("shows a job that works and one that fails, with its error", () => {
    const html = render(
      report({
        jobs: [
          job({
            name: "fixtures.import-a",
            lastSuccess: { at: "2026-12-10T11:10:02.000Z", durationMs: 2500 },
            nextRunAt: "2026-12-10T12:10:00.000Z",
          }),
          job({
            name: "fixtures.import-b",
            lastSuccess: success("2026-12-10T09:00:00.000Z"),
            lastFailure: {
              at: "2026-12-10T10:00:00.000Z",
              durationMs: 300,
              error: "boom: no rows",
            },
          }),
        ],
      }),
    );
    const row = (name: string) => html.split("<tr").find((part) => part.includes(name)) ?? "";
    const working = row("fixtures.import-a");
    expect(working).toContain(text.jobs.health.ok);
    expect(working).not.toContain(text.jobs.health.failing);
    expect(working).toContain("10.12.2026, 11:10 UTC, длилось 2,5 с");
    expect(working).toContain("10.12.2026, 12:10 UTC");
    const failing = row("fixtures.import-b");
    expect(failing).toContain(text.jobs.health.failing);
    expect(failing).toContain("boom: no rows");
    expect(failing).toContain("длилось 300 мс");
    expect(failing).toContain(text.jobs.unscheduled);
  });

  it("warns when the data is stale, and not when it is fresh", () => {
    const stale = render(report({ freshness: { ...report().freshness, stale: true } }));
    expect(stale).toContain('role="alert"');
    expect(stale).toContain(text.stale.title);
    expect(stale).toContain("данные старше 3 ч считаются устаревшими");
    const fresh = render(report());
    expect(fresh).not.toContain('role="alert"');
    expect(fresh).not.toContain(text.stale.title);
  });

  it("says when nothing has been imported yet", () => {
    const html = render(
      report({ freshness: { newestImportAt: null, staleAfterSeconds: 10_800, stale: true } }),
    );
    expect(html).toContain("Данные ещё ни разу не импортировались");
    expect(html).toContain(`Последний импорт: ${text.never}`);
  });

  it("shows the counts and the import log", () => {
    const html = plain(render(report()));
    for (const value of ["1 234", "56 789", "1 200", "Сегодня: +12", "Сегодня: +7", "3 500", "41"])
      expect(html).toContain(value);
    expect(html).toContain(text.refusals.empty);
  });

  it("lists refusals, with their issues when they have some", () => {
    const html = render(
      report({
        imports: {
          ...report().imports,
          latestRefusals: [
            {
              captureId: "42",
              at: "2026-12-10T10:00:00.000Z",
              reason: "no kickoff",
              retryable: false,
              issues: [{ path: ["kickoff"], message: "Required" }],
            },
            {
              captureId: "43",
              at: "2026-12-10T09:00:00.000Z",
              reason: "unknown team",
              retryable: true,
              issues: null,
            },
          ],
        },
      }),
    );
    expect(html).toContain("no kickoff");
    expect(html).toContain("<pre");
    expect(html).toContain("&quot;Required&quot;");
    expect(html).toContain("unknown team");
    expect(html.match(/<pre/g)).toHaveLength(1);
    expect(html).toContain(text.refusals.yes);
    expect(html).toContain(text.refusals.no);
  });
});
