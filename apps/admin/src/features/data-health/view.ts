import type { DataJobStatus } from "@smart-bet/contracts";

// What the data health screen shows, apart from how it is drawn.

/**
 * A job's state at a glance: `failing` when its latest finished run failed, `ok` when it
 * succeeded, `neverRan` before any run finished, `notRegistered` before the worker created it.
 */
export type JobHealth = "ok" | "failing" | "neverRan" | "notRegistered";

export function jobHealthOf(job: DataJobStatus): JobHealth {
  if (!job.registered) return "notRegistered";
  const { lastSuccess, lastFailure } = job;
  if (lastFailure && (!lastSuccess || lastFailure.at > lastSuccess.at)) return "failing";
  if (lastSuccess) return "ok";
  return lastFailure ? "failing" : "neverRan";
}

/** A duration in the unit that reads best: milliseconds, seconds, minutes or hours, one decimal. */
export type Duration = { unit: "ms" | "s" | "min" | "h"; value: number };

export function durationOf(ms: number): Duration {
  if (ms < 1000) return { unit: "ms", value: ms };
  if (ms < 60_000) return { unit: "s", value: Math.round(ms / 100) / 10 };
  if (ms < 3_600_000) return { unit: "min", value: Math.round(ms / 6000) / 10 };
  return { unit: "h", value: Math.round(ms / 360_000) / 10 };
}

/** A refusal's issues as indented JSON; empty when it has none. */
export function issuesText(issues: unknown): string {
  if (issues === null || issues === undefined) return "";
  return JSON.stringify(issues, null, 2);
}
