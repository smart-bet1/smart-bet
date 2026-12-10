import { type Job, type JobResult, PgBoss, type SendOptions, type WorkOptions } from "pg-boss";
import { type LogContext, type Logger, redactString } from "../logger/index.ts";

/** The schema pg-boss keeps its tables in; a reader of those tables names it from here. */
export const BOSS_SCHEMA = "pgboss";

/**
 * Creates the pg-boss client for one process; the composition root starts and stops it.
 * `schedule` and `supervise` turn off its cron and maintenance passes, e.g. for a test seed.
 */
export function createBoss(
  databaseUrl: string,
  log: Logger,
  options: { schedule?: boolean; supervise?: boolean } = {},
): PgBoss {
  const boss = new PgBoss({ connectionString: databaseUrl, schema: BOSS_SCHEMA, ...options });
  boss.on("error", (err) => log.error({ err }, "pg-boss error"));
  return boss;
}

/**
 * A queue name tied to its payload type, so the code that sends a job and the handler that
 * runs it agree on the payload. Declare one per job next to its handler.
 */
export type JobDefinition<T extends object> = {
  readonly name: string;
  /**
   * "data": the job brings data in or keeps it current; `dataJobsIn` finds such jobs among a
   * module surface's exports. Unset for every other job.
   */
  readonly kind?: "data";
  /** Type-only marker; never set at runtime. */
  readonly payload?: T;
};

export const defineJob = <T extends object>(
  name: string,
  options: { kind?: "data" } = {},
): JobDefinition<T> => (options.kind ? { name, kind: options.kind } : { name });

const isDataJob = (value: unknown): value is JobDefinition<object> =>
  typeof value === "object" &&
  value !== null &&
  "kind" in value &&
  value.kind === "data" &&
  "name" in value &&
  typeof value.name === "string";

/**
 * The data jobs among a module surface's exports, e.g. `dataJobsIn(await import("@smart-bet/core"))`:
 * a job a module defines with `kind: "data"` and exports appears without being listed anywhere.
 */
export const dataJobsIn = (exports: Readonly<Record<string, unknown>>): JobDefinition<object>[] =>
  Object.values(exports).filter(isDataJob);

/**
 * What a job stores in pg-boss: the payload, plus the ID of the request that caused it, so the
 * worker's log lines carry the same requestId as the API's.
 */
export type JobData<T> = { payload: T; requestId?: string };

type SendContext = Pick<LogContext, "requestId">;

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
 * Runs a batch handed over by pg-boss with `perJobResults: true`: each job gets a child logger
 * bound to its IDs, logs start, completion or failure, and is settled on its own, so one failed
 * job is retried without failing the others in its batch. Use it through `workJobs`.
 */
export function handleJobs<T extends object>(
  log: Logger,
  // Only its payload type is used: it ties the handler to the payload that sendJob accepts.
  _job: JobDefinition<T>,
  handler: JobHandler<T>,
) {
  return async (jobs: Job<JobData<T>>[]): Promise<JobResult[]> => {
    const results: JobResult[] = [];
    // One at a time, in the order pg-boss handed them over.
    for (const job of jobs) results.push(await runJob(log, job, handler));
    return results;
  };
}

async function runJob<T extends object>(
  log: Logger,
  job: Job<JobData<T>>,
  handler: JobHandler<T>,
): Promise<JobResult> {
  // Bound before anything that can throw, so even a malformed job is logged with its ID.
  let jobLog = log.child({ jobId: job.id, queue: job.name });
  const started = performance.now();
  try {
    const { payload, requestId } = readJobData(job);
    const context = {
      jobId: job.id,
      ...(requestId === undefined ? {} : { requestId }),
    } satisfies LogContext;
    if (requestId !== undefined) jobLog = jobLog.child({ requestId });
    jobLog.info({ retryCount: job.retryCount }, "job started");
    await handler(payload, { ...context, log: jobLog });
    jobLog.info({ durationMs: elapsed(started) }, "job completed");
    return { id: job.id, status: "completed" };
  } catch (err) {
    jobLog.error({ err, durationMs: elapsed(started) }, "job failed");
    // Stored on the job by pg-boss; the stack and context are in the log line above.
    const message = redactString(err instanceof Error ? err.message : String(err));
    return { id: job.id, status: "failed", output: { message } };
  }
}

/**
 * A job sent outside sendJob can carry null or foreign data; it fails alone. A payload is always
 * an object (sendJob's type), so null counts as missing too.
 */
function readJobData<T extends object>(job: Job<JobData<T>>): JobData<T> {
  const { payload, requestId } = job.data ?? ({} as Partial<JobData<T>>);
  if (payload == null) throw new Error("job data has no payload");
  return requestId === undefined ? { payload } : { payload, requestId };
}

/** Options for `workJobs`; per-job settlement is always on and cannot be combined with these. */
export type WorkJobsOptions = Omit<
  WorkOptions,
  "perJobResults" | "transactional" | "transactionTimeoutSeconds" | "includeMetadata"
>;

/** Starts a worker for one job type; returns the worker ID that `boss.offWork` takes. */
export function workJobs<T extends object>(
  boss: PgBoss,
  log: Logger,
  job: JobDefinition<T>,
  handler: JobHandler<T>,
  options: WorkJobsOptions = {},
): Promise<string> {
  return boss.work<JobData<T>>(
    job.name,
    { ...options, perJobResults: true },
    handleJobs(log, job, handler),
  );
}

const elapsed = (since: number) => Math.round(performance.now() - since);
