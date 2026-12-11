import { isStale, utcDayOf } from "../domain/data-health.ts";
import type {
  DataHealthStore,
  DataJobState,
  DataJobStates,
  ImportLog,
  TableCounts,
} from "./ports.ts";

// The admin data health screen: are the data jobs running, what do the tables hold, and how did
// the import from odds-collector go (docs/adr/011-odds-collector-ingestion.md).

export type ReadDataHealthDeps = {
  store: DataHealthStore;
  jobs: DataJobStates;
  staleAfterSeconds: number;
  refusalsLimit: number;
};

export function freshnessOf(
  newestImportAt: Date | null,
  now: Date,
  staleAfterSeconds: number,
): DataHealthReport["freshness"] {
  return {
    newestImportAt,
    staleAfterSeconds,
    stale: isStale(newestImportAt, now, staleAfterSeconds),
  };
}

export type DataHealthReport = {
  asOf: Date;
  todayFrom: Date;
  jobs: DataJobState[];
  counts: TableCounts;
  imports: Omit<ImportLog, "newestImportAt">;
  freshness: { newestImportAt: Date | null; staleAfterSeconds: number; stale: boolean };
};

/** Admin use case: the data health report as of `now`, "today" being its UTC day. */
export async function readDataHealth(
  deps: ReadDataHealthDeps,
  now: Date,
): Promise<DataHealthReport> {
  const today = utcDayOf(now);
  const [jobs, counts, log] = await Promise.all([
    deps.jobs.read(now),
    deps.store.counts(today),
    deps.store.importLog(today, deps.refusalsLimit),
  ]);
  const { newestImportAt, ...imports } = log;
  return {
    asOf: now,
    todayFrom: today.from,
    jobs,
    counts,
    imports,
    freshness: freshnessOf(newestImportAt, now, deps.staleAfterSeconds),
  };
}
