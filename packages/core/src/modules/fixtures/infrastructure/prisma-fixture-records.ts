import { Decimal } from "decimal.js";
import type { Prisma } from "../../../generated/prisma/client.ts";
import type { Db } from "../../../platform/db/index.ts";
import type { FixtureRecords, KnownPrice, Visibility } from "../application/ports.ts";
import { chooseShownPrices, chooseShownResults } from "../domain/record-choice.ts";

/**
 * The availableAt bound of a read (ADR-011): records strictly before `before`; for a backtest bet,
 * also `ownFixtureId`'s pre-match prices known exactly at `before`, its kickoff.
 */
type Cutoff = { before: Date; ownFixtureId?: string };

type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];

async function cutoffOf(tx: Tx, visibility: Visibility): Promise<Cutoff> {
  if ("asOf" in visibility) return { before: visibility.asOf };
  const { fixtureId } = visibility.betOn;
  const fixture = await tx.fixture.findUnique({
    where: { id: fixtureId },
    select: { kickoffAt: true },
  });
  if (!fixture) throw new Error(`Fixture ${fixtureId} does not exist`);
  return { before: fixture.kickoffAt, ownFixtureId: fixtureId };
}

/** Reads the cutoff and the records from one snapshot, so a kickoff change between them is not seen half. */
const inSnapshot = <T>(db: Db, read: (tx: Tx) => Promise<T>) =>
  db.$transaction(read, { isolationLevel: "RepeatableRead" });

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
    const rows = await inSnapshot(db, async (tx) =>
      tx.oddsPrice.findMany({
        where: visiblePricesWhere(fixtureIds, await cutoffOf(tx, visibility)),
        // id order makes a full tie in the choice rule resolve the same way on every read.
        orderBy: { id: "asc" },
        select: priceFields,
      }),
    );
    // Through a string, so the numeric(9,4) value stays exact.
    const prices: KnownPrice[] = rows.map((row) => ({
      ...row,
      price: new Decimal(row.price.toString()),
    }));
    return chooseShownPrices(prices);
  },

  shownResults: async (fixtureIds, visibility) => {
    const rows = await inSnapshot(db, async (tx) =>
      tx.fixtureResult.findMany({
        where: visibleResultsWhere(fixtureIds, await cutoffOf(tx, visibility)),
        // id order makes a full tie in the choice rule resolve the same way on every read.
        orderBy: { id: "asc" },
        select: resultFields,
      }),
    );
    return chooseShownResults(rows);
  },

  // The fixture_kickoff_moved trigger recomputes availableAt in the same statement.
  moveKickoff: async (fixtureId, kickoffAt) => {
    await db.fixture.update({
      where: { id: fixtureId },
      data: { kickoffAt },
      select: { id: true },
    });
  },
});
