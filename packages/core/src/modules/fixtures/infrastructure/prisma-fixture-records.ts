import { Decimal } from "decimal.js";
import { Prisma } from "../../../generated/prisma/client.ts";
import type { Db } from "../../../platform/db/index.ts";
import type { FixtureRecords, KnownPrice, KnownResult, Visibility } from "../application/ports.ts";
import { chooseShownPrices, chooseShownResults } from "../domain/record-choice.ts";

import { type CanonicalRead, canonicalRead } from "./canonical-read.ts";

// The one asOf rule for prices and results (ADR-011). `cutoff` holds the availableAt bound: records
// strictly before `before`; for a backtest bet, also `own` fixture's pre-match prices known exactly
// at `before`, its kickoff. A bet reads its kickoff and the records in one statement, so a kickoff
// change cannot fall between them. No row in `cutoff` means the bet's fixture does not exist.
function cutoff(tables: CanonicalRead, visibility: Visibility): Prisma.Sql {
  return "asOf" in visibility
    ? Prisma.sql`cutoff AS (SELECT ${visibility.asOf}::timestamptz AS before, NULL::uuid AS own)`
    : Prisma.sql`cutoff AS (
        SELECT kickoff_at AS before, id AS own FROM ${tables.fixture}
        WHERE id = ${visibility.betOn.fixtureId}::uuid)`;
}

function refuseMissingBet(visibility: Visibility, cutoffRows: number) {
  if (cutoffRows === 0 && "betOn" in visibility)
    throw new Error(`Fixture ${visibility.betOn.fixtureId} does not exist`);
}

type PriceRow = Omit<KnownPrice, "price"> & { price: string; sourcePriority: number | null };
type ResultRow = KnownResult & { sourcePriority: number | null };
// LEFT JOIN keeps the cutoff row when no record is visible; such a row has only nulls.
type Joined<T> = { [K in keyof T]: T[K] | null };

const present = <T extends { fixtureId: unknown }>(rows: Joined<T>[]) =>
  rows.filter((row) => row.fixtureId !== null) as T[];

export function createPrismaFixtureRecords(db: Db, useCollector = false): FixtureRecords {
  const tables = canonicalRead(useCollector);
  return {
    shownPrices: async (fixtureIds, visibility) => {
      const rows = await db.$queryRaw<Joined<PriceRow>[]>`
      WITH ${cutoff(tables, visibility)}
      SELECT p.fixture_id::text AS "fixtureId", p.market, p.line, p.outcome,
        p.price::text AS price, p.source, p.bookmaker,
        p.received_at AS "receivedAt", p.available_at AS "availableAt",
        ${tables.priority("p")} AS "sourcePriority"
      FROM cutoff LEFT JOIN ${tables.price} p
        ON p.fixture_id = ANY(${[...fixtureIds]}::uuid[])
        AND (p.available_at < cutoff.before
          OR (p.fixture_id = cutoff.own AND p.available_at <= cutoff.before))
      -- id order makes a full tie in the choice rule resolve the same way on every read.
      ORDER BY p.id`;
      refuseMissingBet(visibility, rows.length);
      // numeric(9,4) as text, so the price stays exact.
      return chooseShownPrices(present(rows)).map(({ sourcePriority: _, ...row }) => ({
        ...row,
        price: new Decimal(row.price),
      }));
    },

    shownResults: async (fixtureIds, visibility) => {
      const rows = await db.$queryRaw<Joined<ResultRow>[]>`
      WITH ${cutoff(tables, visibility)}
      SELECT r.fixture_id::text AS "fixtureId", r.home_goals AS "homeGoals",
        r.away_goals AS "awayGoals", r.source,
        r.received_at AS "receivedAt", r.available_at AS "availableAt",
        ${tables.priority("r")} AS "sourcePriority"
      FROM cutoff LEFT JOIN ${tables.result} r
        ON r.fixture_id = ANY(${[...fixtureIds]}::uuid[]) AND r.available_at < cutoff.before
      ORDER BY r.id`;
      refuseMissingBet(visibility, rows.length);
      return chooseShownResults(present(rows)).map(({ sourcePriority: _, ...row }) => row);
    },

    moveKickoff: async (fixtureId, kickoffAt) => {
      if (useCollector)
        throw new Error("Cannot change a fixture through the collector read contract");
      await moveKickoff(db, fixtureId, kickoffAt);
    },
  };
}

/** FixtureRecords.moveKickoff, also callable inside a writer's own transaction. */
export async function moveKickoff(
  db: Db | Prisma.TransactionClient,
  fixtureId: string,
  kickoffAt: Date,
): Promise<void> {
  // The fixture_kickoff_moved trigger recomputes availableAt in the same statement.
  await db.fixture.update({
    where: { id: fixtureId },
    data: { kickoffAt },
    select: { id: true },
  });
}
