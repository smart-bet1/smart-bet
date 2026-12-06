import { type Job, PgBoss, type SendOptions } from "pg-boss";
import type { Logger } from "../logger/index.ts";

/** Creates the pg-boss client for one process; the composition root starts and stops it. */
export function createBoss(databaseUrl: string, log: Logger): PgBoss {
  const boss = new PgBoss(databaseUrl);
  boss.on("error", (err) => log.error({ err }, "pg-boss error"));
  return boss;
}

/**
 * A queue name tied to its payload type, so the code that sends a job and the handler that
 * runs it agree on the payload. Declare one per job next to its handler.
 */
export type JobDefinition<T extends object> = {
  readonly name: string;
  /** Type-only marker; never set at runtime. */
  readonly payload?: T;
};

export const defineJob = <T extends object>(name: string): JobDefinition<T> => ({ name });

/**
 * What a job stores in pg-boss: the payload, plus the ID of the request that caused it, so the
 * worker's log lines carry the same requestId as the API's.
 */
export type JobData<T> = { payload: T; requestId?: string };

export type SendContext = { requestId?: string };

/** The part of PgBoss that sendJob uses; tests pass a fake. */
export type JobSender = {
  send(name: string, data: object, options: SendOptions): Promise<string | null>;
};

/** Enqueues a job, carrying the caller's request ID into the job data. */
export function sendJob<T extends object>(
  boss: JobSender,
  job: JobDefinition<T>,
  payload: T,
  context: SendContext,
  options: SendOptions = {},
): Promise<string | null> {
  const data: JobData<T> =
    context.requestId === undefined ? { payload } : { payload, requestId: context.requestId };
  return boss.send(job.name, data, options);
}

export type JobRunContext = {
  /** Bound to jobId, queue and, when the job came from a request, requestId. */
  log: Logger;
  jobId: string;
  /** Pass on to `sendJob` when this job enqueues another. */
  requestId?: string;
};

export type JobHandler<T> = (payload: T, context: JobRunContext) => Promise<void>;

/**
 * Wraps a job handler for `boss.work`: each job runs with a child logger bound to its IDs and
 * logs when it starts, completes or fails. A failure is rethrown so pg-boss retries the job.
 */
export function handleJobs<T extends object>(
  log: Logger,
  // Only its payload type is used: it ties the handler to the payload that sendJob accepts.
  _job: JobDefinition<T>,
  handler: JobHandler<T>,
) {
  return async (jobs: Job<JobData<T>>[]): Promise<void> => {
    for (const job of jobs) {
      const { payload, requestId } = job.data;
      const jobLog = log.child({
        jobId: job.id,
        queue: job.name,
        ...(requestId === undefined ? {} : { requestId }),
      });
      const started = performance.now();
      jobLog.info({ retryCount: job.retryCount }, "job started");
      try {
        await handler(payload, {
          log: jobLog,
          jobId: job.id,
          ...(requestId === undefined ? {} : { requestId }),
        });
      } catch (err) {
        jobLog.error({ err, durationMs: elapsed(started) }, "job failed");
        throw err;
      }
      jobLog.info({ durationMs: elapsed(started) }, "job completed");
    }
  };
}

const elapsed = (since: number) => Math.round(performance.now() - since);
