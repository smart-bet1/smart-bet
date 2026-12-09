import { Decimal } from "decimal.js";
import type { Prisma } from "../../../generated/prisma/client.ts";
import type { Db } from "../../../platform/db/index.ts";
import type { FixtureRecords, KnownPrice, Visibility } from "../application/ports.ts";
import { chooseShownPrices, chooseShownResults } from "../domain/record-choice.ts";

/** The availableAt bound of a read: before `before`, and at it too for `ownFixtureId`'s prices. */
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

// The one asOf rule for prices and results (ADR-011): every analytical read of them goes through
// this filter. `ownPrices` admits a bet's own pre-match prices known exactly at its kickoff.
function visibleWhere(fixtureIds: readonly string[], cutoff: Cutoff, ownPrices: boolean) {
  const inFixtures = { fixtureId: { in: [...fixtureIds] } };
  const before = { availableAt: { lt: cutoff.before } };
  if (!ownPrices || cutoff.ownFixtureId === undefined) return { ...inFixtures, ...before };
  return {
    ...inFixtures,
    OR: [before, { fixtureId: cutoff.ownFixtureId, availableAt: { lte: cutoff.before } }],
  };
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
    const cutoff = await cutoffOf(db, visibility);
    const rows = await db.oddsPrice.findMany({
      where: visibleWhere(fixtureIds, cutoff, true),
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
      where: visibleWhere(fixtureIds, await cutoffOf(db, visibility), false),
      // id order makes a full tie in the choice rule resolve the same way on every read.
      orderBy: { id: "asc" },
      select: resultFields,
    });
    return chooseShownResults(rows);
  },
});
