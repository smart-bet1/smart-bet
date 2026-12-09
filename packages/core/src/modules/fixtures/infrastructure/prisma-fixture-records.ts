import { Decimal } from "decimal.js";
import type { Prisma } from "../../../generated/prisma/client.ts";
import type { Db } from "../../../platform/db/index.ts";
import type { FixtureRecords, KnownPrice, Visibility } from "../application/ports.ts";
import { resultKnownBy } from "../domain/availability.ts";
import { chooseShownPrices, chooseShownResults } from "../domain/record-choice.ts";

/**
 * The availableAt bound of a read (ADR-011): records strictly before `before`; for a backtest bet,
 * also `ownFixtureId`'s pre-match prices known exactly at `before`, its kickoff.
 */
type Cutoff = { before: Date; ownFixtureId?: string };

async function cutoffOf(db: Db, visibility: Visibility): Promise<Cutoff> {
  if ("asOf" in visibility) return { before: visibility.asOf };
  const { fixtureId } = visibility.betOn;
  const fixture = await db.fixture.findUnique({
    where: { id: fixtureId },
    select: { kickoffAt: true },
  });
  if (!fixture) throw new Error(`Fixture ${fixtureId} does not exist`);
  return { before: fixture.kickoffAt, ownFixtureId: fixtureId };
}

// The one asOf rule for prices and results: every analytical read of them goes through these two.
const inFixtures = (fixtureIds: readonly string[]) => ({ fixtureId: { in: [...fixtureIds] } });

const visibleResultsWhere = (fixtureIds: readonly string[], cutoff: Cutoff) =>
  ({
    ...inFixtures(fixtureIds),
    availableAt: { lt: cutoff.before },
  }) satisfies Prisma.FixtureResultWhereInput;

function visiblePricesWhere(fixtureIds: readonly string[], cutoff: Cutoff) {
  const before = { availableAt: { lt: cutoff.before } };
  if (cutoff.ownFixtureId === undefined)
    return { ...inFixtures(fixtureIds), ...before } satisfies Prisma.OddsPriceWhereInput;
  return {
    ...inFixtures(fixtureIds),
    OR: [before, { fixtureId: cutoff.ownFixtureId, availableAt: { lte: cutoff.before } }],
  } satisfies Prisma.OddsPriceWhereInput;
}

const priceFields = {
  fixtureId: true,
  market: true,
  line: true,
  outcome: true,
  price: true,
  source: true,
  bookmaker: true,
  receivedAt: true,
  availableAt: true,
} as const satisfies Prisma.OddsPriceSelect;

const resultFields = {
  fixtureId: true,
  homeGoals: true,
  awayGoals: true,
  source: true,
  receivedAt: true,
  availableAt: true,
} as const satisfies Prisma.FixtureResultSelect;

export const createPrismaFixtureRecords = (db: Db): FixtureRecords => ({
  shownPrices: async (fixtureIds, visibility) => {
    const rows = await db.oddsPrice.findMany({
      where: visiblePricesWhere(fixtureIds, await cutoffOf(db, visibility)),
      // id order makes a full tie in the choice rule resolve the same way on every read.
      orderBy: { id: "asc" },
      select: priceFields,
    });
    // Through a string, so the numeric(9,4) value stays exact.
    const prices: KnownPrice[] = rows.map((row) => ({
      ...row,
      price: new Decimal(row.price.toString()),
    }));
    return chooseShownPrices(prices);
  },

  shownResults: async (fixtureIds, visibility) => {
    const rows = await db.fixtureResult.findMany({
      where: visibleResultsWhere(fixtureIds, await cutoffOf(db, visibility)),
      // id order makes a full tie in the choice rule resolve the same way on every read.
      orderBy: { id: "asc" },
      select: resultFields,
    });
    return chooseShownResults(rows);
  },

  moveKickoff: (fixtureId, kickoffAt) =>
    db.$transaction(async (tx) => {
      // The fixture row lock makes concurrent moves of one fixture apply one after the other.
      await tx.fixture.update({ where: { id: fixtureId }, data: { kickoffAt } });
      const early = await tx.fixtureResult.count({
        where: { fixtureId, receivedAt: { lt: kickoffAt } },
      });
      if (early > 0)
        throw new Error(
          `Fixture ${fixtureId} has a result received before ${kickoffAt.toISOString()}`,
        );
      // SQL forms of priceAvailableAt and resultAvailableAt (domain/availability.ts); the bounds
      // come from there, so the rule has one definition.
      await tx.$executeRaw`
        UPDATE odds_price SET available_at = LEAST(received_at, ${kickoffAt})
        WHERE fixture_id = ${fixtureId}::uuid`;
      await tx.$executeRaw`
        UPDATE fixture_result SET available_at = LEAST(received_at, ${resultKnownBy(kickoffAt)})
        WHERE fixture_id = ${fixtureId}::uuid`;
    }),
});
