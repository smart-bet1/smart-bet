import type { DataJobStatus } from "@smart-bet/contracts";
import { describe, expect, it } from "vitest";
import { durationOf, issuesText, jobHealthOf } from "./view.ts";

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
