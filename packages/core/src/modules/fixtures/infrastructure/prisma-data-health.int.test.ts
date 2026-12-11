import { randomInt } from "node:crypto";
import { afterAll, expect, it } from "vitest";
import { Prisma } from "../../../generated/prisma/client.ts";
import { loadConfigOrExit } from "../../../platform/config/index.ts";
import { createDb } from "../../../platform/db/index.ts";
import { utcDayOf } from "../domain/data-health.ts";
import { createPrismaDataHealth, newestSuccessfulImport } from "./prisma-data-health.ts";

// The data health counts against PostgreSQL. Other suites write to the same tables at the same
// time, so everything runs in one REPEATABLE READ transaction: the store and the hand-written SQL
// see one snapshot. The transaction is rolled back, so the seeded rows never stay.

const db = createDb(loadConfigOrExit().databaseUrl);
afterAll(() => db.$disconnect());

class Rollback extends Error {}

const HOUR = 3_600_000;

it("counts tables and the import log as hand-written SQL does", async () => {
  const now = new Date();
  const today = utcDayOf(now);
  const yesterday = new Date(today.from.getTime() - HOUR);
  const lastMsToday = new Date(today.until.getTime() - 1);
  // Far above the collector's IDs, and random, so a parallel run never collides.
  const capture = () => BigInt(9_000_000_000_000 + randomInt(0, 2 ** 40));

  const check = db.$transaction(
    async (tx) => {
      const store = createPrismaDataHealth(tx);
      const before = { counts: await store.counts(today), log: await store.importLog(today, 5) };

      const championship = await tx.championship.create({ data: { name: "Health league" } });
      const home = await tx.team.create({ data: { name: "Health home" } });
      const away = await tx.team.create({ data: { name: "Health away" } });
      const fixture = (createdAt: Date) =>
        tx.fixture.create({
          data: {
            championshipId: championship.id,
            homeTeamId: home.id,
            awayTeamId: away.id,
            kickoffAt: new Date("2026-05-01T18:00:00Z"),
            createdAt,
          },
        });
      const added = await fixture(now);
      const older = await fixture(yesterday);
      const record = (fixtureId: string, n: number) => ({
        fixtureId,
        source: "primatips",
        sourceRecord: `health-test:${fixtureId}:${n}`,
        receivedAt: new Date("2026-05-01T20:00:00Z"),
      });
      await tx.oddsPrice.createMany({
        data: ["home", "draw", "away"].map((outcome, n) => ({
          ...record(added.id, n),
          market: "1x2",
          line: "",
          outcome,
          price: "2.0000",
        })),
      });
      await tx.fixtureResult.create({
        data: { ...record(added.id, 9), homeGoals: 1, awayGoals: 0, importedAt: now },
      });
      await tx.fixtureResult.create({
        data: { ...record(older.id, 9), homeGoals: 0, awayGoals: 0, importedAt: yesterday },
      });
      const refused = capture();
      await tx.collectedCaptureImport.createMany({
        data: [
          { captureId: capture(), outcome: "imported", importedAt: now },
          { captureId: capture(), outcome: "imported", importedAt: yesterday },
          {
            captureId: refused,
            outcome: "rejected",
            reason: "no kickoff",
            retryable: false,
            issues: [{ path: ["kickoff"], message: "Required" }],
            importedAt: lastMsToday,
          },
          {
            captureId: capture(),
            outcome: "rejected",
            reason: "unknown team",
            retryable: true,
            importedAt: yesterday,
          },
        ],
      });

      const counts = await store.counts(today);
      const log = await store.importLog(today, 5);

      // The seeded rows, counted on top of what the snapshot already held.
      expect(counts).toEqual({
        fixtures: before.counts.fixtures + 2,
        prices: before.counts.prices + 3,
        results: before.counts.results + 2,
        fixturesToday: before.counts.fixturesToday + 1,
        resultsToday: before.counts.resultsToday + 1,
      });
      expect(log.today).toEqual({
        imported: before.log.today.imported + 1,
        rejected: before.log.today.rejected + 1,
      });
      expect(log.total).toEqual({
        imported: before.log.total.imported + 2,
        rejected: before.log.total.rejected + 2,
      });
      expect(log.latestRefusals[0]).toEqual({
        captureId: refused,
        at: lastMsToday,
        reason: "no kickoff",
        retryable: false,
        issues: [{ path: ["kickoff"], message: "Required" }],
      });
      expect(log.latestRefusals.length).toBeLessThanOrEqual(5);
      const previousSuccess = before.log.newestImportAt;
      const latestSuccess = previousSuccess && previousSuccess > now ? previousSuccess : now;
      expect(await newestSuccessfulImport(tx)).toEqual(latestSuccess);
      expect(log.newestImportAt).toEqual(latestSuccess);

      // The same numbers, written out by hand.
      const [sql] = await tx.$queryRaw<
        {
          fixtures: number;
          prices: number;
          results: number;
          fixtures_today: number;
          results_today: number;
          imported_today: number;
          rejected_today: number;
          imported_total: number;
          rejected_total: number;
          newest: Date | null;
        }[]
      >`
        SELECT
          (SELECT count(*)::int FROM fixture) AS fixtures,
          (SELECT count(*)::int FROM odds_price) AS prices,
          (SELECT count(*)::int FROM fixture_result) AS results,
          (SELECT count(*)::int FROM fixture
             WHERE (created_at AT TIME ZONE 'UTC')::date = (${now}::timestamptz AT TIME ZONE 'UTC')::date) AS fixtures_today,
          (SELECT count(*)::int FROM fixture_result
             WHERE (imported_at AT TIME ZONE 'UTC')::date = (${now}::timestamptz AT TIME ZONE 'UTC')::date) AS results_today,
          (SELECT count(*)::int FROM collected_capture_import WHERE outcome = 'imported'
             AND (imported_at AT TIME ZONE 'UTC')::date = (${now}::timestamptz AT TIME ZONE 'UTC')::date) AS imported_today,
          (SELECT count(*)::int FROM collected_capture_import WHERE outcome = 'rejected'
             AND (imported_at AT TIME ZONE 'UTC')::date = (${now}::timestamptz AT TIME ZONE 'UTC')::date) AS rejected_today,
          (SELECT count(*)::int FROM collected_capture_import WHERE outcome = 'imported') AS imported_total,
          (SELECT count(*)::int FROM collected_capture_import WHERE outcome = 'rejected') AS rejected_total,
          (SELECT imported_at FROM collected_capture_import WHERE outcome = 'imported'
             ORDER BY imported_at DESC LIMIT 1) AS newest`;
      expect(counts).toEqual({
        fixtures: sql?.fixtures,
        prices: sql?.prices,
        results: sql?.results,
        fixturesToday: sql?.fixtures_today,
        resultsToday: sql?.results_today,
      });
      expect(log.today).toEqual({ imported: sql?.imported_today, rejected: sql?.rejected_today });
      expect(log.total).toEqual({ imported: sql?.imported_total, rejected: sql?.rejected_total });
      expect(log.newestImportAt).toEqual(sql?.newest);
      throw new Rollback();
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 20_000 },
  );
  await expect(check).rejects.toBeInstanceOf(Rollback);
});
