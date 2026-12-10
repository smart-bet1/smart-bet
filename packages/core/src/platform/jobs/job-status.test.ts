import { describe, expect, it } from "vitest";
import { errorOf, type FinishedJobRow, toJobStatus } from "./job-status.ts";
import { dataJobsIn, defineJob, isDataJob } from "./jobs.ts";

const NAME = "fixtures.import-collected-odds";
const at = (iso: string) => new Date(iso);

const row = (
  state: FinishedJobRow["state"],
  started: string,
  completed: string,
  output?: unknown,
) =>
  ({
    name: NAME,
    state,
    startedOn: at(started),
    completedOn: at(completed),
    output: output ?? null,
  }) satisfies FinishedJobRow;

describe("toJobStatus", () => {
  it("takes the latest success and failure, their durations, the error and the soonest run", () => {
    const status = toJobStatus(NAME, {
      registered: true,
      finished: [
        row("completed", "2026-12-10T09:10:00.000Z", "2026-12-10T09:10:02.500Z"),
        row("completed", "2026-12-10T10:10:00.000Z", "2026-12-10T10:10:01.000Z"),
        row("failed", "2026-12-10T08:10:00.000Z", "2026-12-10T08:10:30.000Z", {
          message: "collector unreachable",
        }),
        {
          ...row("completed", "2026-12-10T11:00:00.000Z", "2026-12-10T11:00:01.000Z"),
          name: "other",
        },
      ],
      nextRuns: [at("2026-12-10T12:10:00.000Z"), at("2026-12-10T11:10:00.000Z")],
    });
    expect(status).toEqual({
      name: NAME,
      registered: true,
      lastSuccess: { at: at("2026-12-10T10:10:01.000Z"), durationMs: 1000 },
      lastFailure: {
        at: at("2026-12-10T08:10:30.000Z"),
        durationMs: 30_000,
        error: "collector unreachable",
      },
      nextRunAt: at("2026-12-10T11:10:00.000Z"),
    });
  });

  it("reports a queue that never ran and has no schedule", () => {
    expect(toJobStatus(NAME, { registered: false, finished: [], nextRuns: [] })).toEqual({
      name: NAME,
      registered: false,
      lastSuccess: null,
      lastFailure: null,
      nextRunAt: null,
    });
  });

  it("leaves the duration unknown when the job has no start time", () => {
    const status = toJobStatus(NAME, {
      registered: true,
      finished: [
        { ...row("completed", "2026-12-10T09:00:00Z", "2026-12-10T09:00:01Z"), startedOn: null },
      ],
      nextRuns: [],
    });
    expect(status.lastSuccess).toEqual({ at: at("2026-12-10T09:00:01Z"), durationMs: null });
  });
});

describe("errorOf", () => {
  it.each([
    [{ message: "boom" }, "boom"],
    [{ name: "Error", message: "serialized" }, "serialized"],
    [{ code: 42 }, '{"code":42}'],
    ["plain text", "plain text"],
    [null, ""],
  ])("reads %j as %j", (output, expected) => {
    expect(errorOf(output)).toBe(expected);
  });
});

describe("data jobs", () => {
  it("finds the job definitions marked as data among exports", () => {
    const data = defineJob("test.data", { kind: "data" });
    const other = defineJob("test.other");
    expect(isDataJob(data)).toBe(true);
    expect(isDataJob(other)).toBe(false);
    expect(dataJobsIn({ data, other, helper: () => 1, value: null })).toEqual([data]);
  });
});
