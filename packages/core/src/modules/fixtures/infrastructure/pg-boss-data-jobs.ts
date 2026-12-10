import { fromPrisma, PgBoss, type Schedule } from "pg-boss";
import { Prisma } from "../../../generated/prisma/client.ts";
import type { Db } from "../../../platform/db/index.ts";
import { BOSS_SCHEMA } from "../../../platform/jobs/index.ts";
import type { DataJobState, DataJobStates } from "../application/ports.ts";

// The state of the data jobs in pg-boss: whether each queue exists, its last success and last
// failure, and when its schedule fires next. Queues and schedules come from pg-boss's API; the
// last runs from its job table, since findJobs() has no state filter and walks every retained job
// oldest first. pg-boss keeps finished jobs only for its retention (7 days by default).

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
export function toJobState(
  name: string,
  input: {
    registered: boolean;
    finished: readonly FinishedJobRow[];
    nextRuns: readonly Date[];
  },
): DataJobState {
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

/** The data jobs' states, read over the app's own Prisma client; it never starts pg-boss. */
export function createPgBossDataJobs(db: Db, names: readonly string[]): DataJobStates {
  // Not started: only its read methods are used, over the Prisma client's connection.
  const boss = new PgBoss({ db: fromPrisma(db), schema: BOSS_SCHEMA });
  const jobTable = Prisma.raw(`"${BOSS_SCHEMA}".job`);

  const nextRunsOf = (schedules: readonly Schedule[], now: Date): Date[] =>
    schedules.flatMap((schedule) =>
      boss.previewSchedule(schedule.cron, { tz: schedule.timezone, from: now, count: 1 }),
    );

  return {
    read: async (now) => {
      if (names.length === 0) return [];
      const list = [...names];
      // Until the worker first starts pg-boss, its schema does not exist: no queue is registered.
      const [{ ready }] = await db.$queryRaw<[{ ready: boolean }]>`
        SELECT to_regclass(${`"${BOSS_SCHEMA}".job`}::text) IS NOT NULL AS ready`;
      if (!ready) {
        return list.map((name) =>
          toJobState(name, { registered: false, finished: [], nextRuns: [] }),
        );
      }
      const [queues, schedules, finished] = await Promise.all([
        boss.getQueues(list),
        Promise.all(list.map((name) => boss.getSchedules(name))),
        // One row per queue and state: its latest completed and its latest failed job.
        db.$queryRaw<FinishedJobRow[]>`
          SELECT DISTINCT ON (name, state)
                 name, state::text AS state, started_on AS "startedOn",
                 completed_on AS "completedOn", output
          FROM ${jobTable}
          WHERE name = ANY(${list}::text[]) AND state IN ('completed', 'failed')
          ORDER BY name, state, completed_on DESC NULLS LAST`,
      ]);
      const registered = new Set(queues.map((queue) => queue.name));
      return list.map((name, index) =>
        toJobState(name, {
          registered: registered.has(name),
          finished,
          nextRuns: nextRunsOf(schedules[index] ?? [], now),
        }),
      );
    },
  };
}
