import type { Db } from "../../../platform/db/index.ts";
import type { CaptureRefusalRow, DataHealthStore, OutcomeCounts } from "../application/ports.ts";

// Reads for the data health report: whole-table counts, plus the newest import and the latest
// refusals of collected_capture_import, sorted without an index. These tables are small today;
// add an index on collected_capture_import (outcome, imported_at DESC) when they grow.

/** Takes a transaction too, so a test can read the counts and its own SQL from one snapshot. */
type Client = Pick<Db, "$queryRaw">;

type Day = { from: Date; until: Date };

type CountsRow = {
  fixtures: bigint;
  prices: bigint;
  results: bigint;
  fixturesToday: bigint;
  resultsToday: bigint;
};

type OutcomeRow = { outcome: string; total: bigint; today: bigint };

const outcomesOf = (rows: OutcomeRow[], pick: "total" | "today"): OutcomeCounts => ({
  imported: Number(rows.find((row) => row.outcome === "imported")?.[pick] ?? 0),
  rejected: Number(rows.find((row) => row.outcome === "rejected")?.[pick] ?? 0),
});

export async function newestSuccessfulImport(db: Client): Promise<Date | null> {
  const [row] = await db.$queryRaw<{ at: Date | null }[]>`
    SELECT max(imported_at) AS at FROM collected_capture_import WHERE outcome = 'imported'`;
  if (!row) throw new Error("Missing newest successful import aggregate");
  return row.at;
}

export function createPrismaDataHealth(db: Client): DataHealthStore {
  return {
    counts: async ({ from, until }: Day) => {
      // A fixture is added when it is created; a result when the import stored it.
      const [row] = await db.$queryRaw<CountsRow[]>`
        SELECT
          (SELECT count(*) FROM fixture) AS fixtures,
          (SELECT count(*) FROM odds_price) AS prices,
          (SELECT count(*) FROM fixture_result) AS results,
          (SELECT count(*) FROM fixture
             WHERE created_at >= ${from} AND created_at < ${until}) AS "fixturesToday",
          (SELECT count(*) FROM fixture_result
             WHERE imported_at >= ${from} AND imported_at < ${until}) AS "resultsToday"`;
      if (!row) throw new Error("count query returned no row");
      return {
        fixtures: Number(row.fixtures),
        prices: Number(row.prices),
        results: Number(row.results),
        fixturesToday: Number(row.fixturesToday),
        resultsToday: Number(row.resultsToday),
      };
    },
    importLog: async ({ from, until }: Day, refusalsLimit: number) => {
      const [outcomes, refusals, newestImportAt] = await Promise.all([
        db.$queryRaw<OutcomeRow[]>`
          SELECT outcome, count(*) AS total,
                 count(*) FILTER (WHERE imported_at >= ${from} AND imported_at < ${until}) AS today
          FROM collected_capture_import
          GROUP BY outcome`,
        db.$queryRaw<CaptureRefusalRow[]>`
          SELECT capture_id AS "captureId", imported_at AS at, reason, retryable, issues
          FROM collected_capture_import
          WHERE outcome = 'rejected'
          ORDER BY imported_at DESC, capture_id DESC
          LIMIT ${refusalsLimit}`,
        newestSuccessfulImport(db),
      ]);
      return {
        today: outcomesOf(outcomes, "today"),
        total: outcomesOf(outcomes, "total"),
        latestRefusals: refusals,
        newestImportAt,
      };
    },
  };
}
