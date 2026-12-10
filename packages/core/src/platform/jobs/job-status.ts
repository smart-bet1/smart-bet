import { fromPrisma, PgBoss, type Schedule } from "pg-boss";
import type { Db } from "../db/index.ts";

// Reads the state of jobs from pg-boss for the admin area: whether each queue exists, its last
// success and last failure, and when its schedule fires next. Queues and schedules come from
// pg-boss's API; the last runs from its job table, since findJobs() has no state filter and walks
// every retained job oldest first.

/** pg-boss's default schema, which createBoss uses. */
const SCHEMA = "pgboss";

export type JobRun = { at: Date; durationMs: number | null };

export type JobStatus = {
  name: string;
  /** The queue exists: a worker has created it. */
  registered: boolean;
  lastSuccess: JobRun | null;
  /** The latest job that failed for good, after its retries. */
  lastFailure: (JobRun & { error: string }) | null;
  /** The next occurrence of the queue's schedules after `now`; null without one. */
  nextRunAt: Date | null;
};

/** The latest completed and the latest failed job of a queue, as the job table stores them. */
export type FinishedJobRow = {
  name: string;
  state: "completed" | "failed";
  startedOn: Date | null;
  completedOn: Date | null;
  output: unknown;
};

const durationOf = (row: FinishedJobRow): number | null =>
  row.startedOn && row.completedOn
    ? Math.max(0, row.completedOn.getTime() - row.startedOn.getTime())
    : null;

/**
 * The error a failed job stored: workJobs stores `{ message }`, already redacted; pg-boss stores
 * a serialized error, with a message too. Anything else is shown as JSON.
 */
export function errorOf(output: unknown): string {
  if (typeof output === "object" && output !== null && "message" in output) {
    const { message } = output;
    if (typeof message === "string" && message !== "") return message;
  }
  if (output === null || output === undefined) return "";
  return typeof output === "string" ? output : JSON.stringify(output);
}

/** Puts together one queue's status from what pg-boss holds; pure, for tests. */
export function toJobStatus(
  name: string,
  input: {
    registered: boolean;
    finished: readonly FinishedJobRow[];
    nextRuns: readonly Date[];
  },
): JobStatus {
  const latest = (state: FinishedJobRow["state"]) =>
    input.finished
      .filter((row) => row.name === name && row.state === state && row.completedOn)
      .sort((a, b) => (b.completedOn?.getTime() ?? 0) - (a.completedOn?.getTime() ?? 0))[0];
  const success = latest("completed");
  const failure = latest("failed");
  const nextRunAt = input.nextRuns.reduce<Date | null>(
    (soonest, at) => (soonest === null || at < soonest ? at : soonest),
    null,
  );
  return {
    name,
    registered: input.registered,
    lastSuccess: success?.completedOn
      ? { at: success.completedOn, durationMs: durationOf(success) }
      : null,
    lastFailure: failure?.completedOn
      ? { at: failure.completedOn, durationMs: durationOf(failure), error: errorOf(failure.output) }
      : null,
    nextRunAt,
  };
}

export type JobStatusReader = {
  /** The status of each named queue, in the order given. */
  read: (names: readonly string[], now: Date) => Promise<JobStatus[]>;
};

/** A reader over the app's own Prisma client; it never starts pg-boss or opens a pool. */
export function createJobStatusReader(db: Db): JobStatusReader {
  // Not started: only its read methods are used, over the Prisma client's connection.
  const boss = new PgBoss({ db: fromPrisma(db), schema: SCHEMA });

  const nextRunsOf = (schedules: readonly Schedule[], now: Date): Date[] =>
    schedules.flatMap((schedule) =>
      boss.previewSchedule(schedule.cron, { tz: schedule.timezone, from: now, count: 1 }),
    );

  return {
    read: async (names, now) => {
      if (names.length === 0) return [];
      const list = [...names];
      const [queues, schedules, finished] = await Promise.all([
        boss.getQueues(list),
        Promise.all(list.map((name) => boss.getSchedules(name))),
        // One row per queue and state: its latest completed and its latest failed job.
        db.$queryRaw<FinishedJobRow[]>`
          SELECT DISTINCT ON (name, state)
                 name, state::text AS state, started_on AS "startedOn",
                 completed_on AS "completedOn", output
          FROM pgboss.job
          WHERE name = ANY(${list}::text[]) AND state IN ('completed', 'failed')
          ORDER BY name, state, completed_on DESC NULLS LAST`,
      ]);
      const registered = new Set(queues.map((queue) => queue.name));
      return list.map((name, index) =>
        toJobStatus(name, {
          registered: registered.has(name),
          finished,
          nextRuns: nextRunsOf(schedules[index] ?? [], now),
        }),
      );
    },
  };
}
