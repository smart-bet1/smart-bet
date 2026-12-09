import { Prisma } from "../../../generated/prisma/client.ts";
import type { Db } from "../../../platform/db/index.ts";
import type { GridPage, MatchGridReader } from "../application/match-grid.ts";
import { SOURCE_ORDER } from "../domain/availability.ts";
import { GRID_COLUMNS, type GridColumn, type GridRow, gridColumns } from "../domain/match-grid.ts";

type FixtureRow = {
  id: string;
  kickoffAt: Date;
  championshipId: string;
  championshipName: string;
  homeId: string;
  homeName: string;
  awayId: string;
  awayName: string;
  homeGoals: number | null;
  awayGoals: number | null;
};

type PriceRow = { fixtureId: string; market: string; line: string; outcome: string; price: string };

const keyOf = (market: string, line: string, outcome: string) => `${market}|${line}|${outcome}`;

const columnByKey = new Map<string, GridColumn>(
  gridColumns.map((column) => {
    const { market, line, outcome } = GRID_COLUMNS[column];
    return [keyOf(market, line, outcome), column];
  }),
);

// Which record wins among those known as of asOf (docs/adr/011-odds-collector-ingestion.md,
// "Which price a match shows"); the ID only makes the choice deterministic.
const latestFirst = (alias: string) => {
  const t = Prisma.raw(alias);
  return Prisma.sql`ORDER BY ${t}.available_at DESC,
    array_position(${[...SOURCE_ORDER]}::text[], ${t}.source), ${t}.received_at DESC, ${t}.id DESC`;
};

/**
 * One price range filter: the candidate set comes from the (market, line, outcome, price) index,
 * then the column's price as of asOf must itself fall in the range, since a later price wins.
 */
function priceFilter(
  page: GridPage,
  filter: NonNullable<GridPage["filter"]["prices"]>[number],
  index: number,
) {
  const { market, line, outcome } = GRID_COLUMNS[filter.column];
  const { from, to } = filter.range;
  const alias = Prisma.raw(`pf${index}`);
  const join = Prisma.sql`CROSS JOIN LATERAL (
      SELECT p.price FROM odds_price p
      WHERE p.fixture_id = f.id AND p.market = ${market} AND p.line = ${line}
        AND p.outcome = ${outcome} AND p.available_at < ${page.asOf}::timestamptz
      ${latestFirst("p")}
      LIMIT 1) ${alias}`;
  const where = Prisma.sql`f.id IN (
      SELECT c.fixture_id FROM odds_price c
      WHERE c.market = ${market} AND c.line = ${line} AND c.outcome = ${outcome}
        AND c.price >= ${from}::numeric AND c.price < ${to}::numeric
        AND c.available_at < ${page.asOf}::timestamptz)
    AND ${alias}.price >= ${from}::numeric AND ${alias}.price < ${to}::numeric`;
  return { join, where };
}

async function listFixtures(db: Db, page: GridPage): Promise<FixtureRow[]> {
  const { filter, cursor, asOf } = page;
  const prices = (filter.prices ?? []).map((price, index) => priceFilter(page, price, index));
  const conditions: Prisma.Sql[] = prices.map((price) => price.where);
  if (filter.championshipId)
    conditions.push(Prisma.sql`f.championship_id = ${filter.championshipId}::uuid`);
  if (filter.teamId)
    conditions.push(
      Prisma.sql`(f.home_team_id = ${filter.teamId}::uuid OR f.away_team_id = ${filter.teamId}::uuid)`,
    );
  if (cursor)
    conditions.push(
      Prisma.sql`(f.kickoff_at, f.id) < (${cursor.kickoffAt}::timestamptz, ${cursor.id}::uuid)`,
    );
  const joins =
    prices.length > 0
      ? Prisma.join(
          prices.map((price) => price.join),
          " ",
        )
      : Prisma.empty;
  const where =
    conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}` : Prisma.empty;

  // The page is cut first, so names and results are looked up for its rows only.
  return db.$queryRaw<FixtureRow[]>`
    WITH page AS (
      SELECT f.id, f.kickoff_at, f.championship_id, f.home_team_id, f.away_team_id
      FROM fixture f ${joins}
      ${where}
      ORDER BY f.kickoff_at DESC, f.id DESC
      LIMIT ${page.limit}
    )
    SELECT page.id::text AS id, page.kickoff_at AS "kickoffAt",
           c.id::text AS "championshipId", c.name AS "championshipName",
           home.id::text AS "homeId", home.name AS "homeName",
           away.id::text AS "awayId", away.name AS "awayName",
           r.home_goals AS "homeGoals", r.away_goals AS "awayGoals"
    FROM page
    JOIN championship c ON c.id = page.championship_id
    JOIN team home ON home.id = page.home_team_id
    JOIN team away ON away.id = page.away_team_id
    LEFT JOIN LATERAL (
      SELECT r.home_goals, r.away_goals FROM fixture_result r
      WHERE r.fixture_id = page.id AND r.available_at < ${asOf}::timestamptz
      ${latestFirst("r")}
      LIMIT 1) r ON true
    ORDER BY page.kickoff_at DESC, page.id DESC`;
}

/** The winning price of every grid column of these fixtures, as exact decimal strings. */
function listPrices(db: Db, fixtureIds: string[], asOf: Date): Promise<PriceRow[]> {
  const columns = gridColumns.map((column) => GRID_COLUMNS[column]);
  return db.$queryRaw<PriceRow[]>`
    SELECT DISTINCT ON (p.fixture_id, p.market, p.line, p.outcome)
           p.fixture_id::text AS "fixtureId", p.market, p.line, p.outcome, p.price::text AS price
    FROM odds_price p
    WHERE p.fixture_id = ANY(${fixtureIds}::uuid[]) AND p.available_at < ${asOf}::timestamptz
      AND (p.market, p.line, p.outcome) IN (
        SELECT * FROM unnest(${columns.map((c) => c.market)}::text[],
                             ${columns.map((c) => c.line)}::text[],
                             ${columns.map((c) => c.outcome)}::text[]))
    ORDER BY p.fixture_id, p.market, p.line, p.outcome, p.available_at DESC,
      array_position(${[...SOURCE_ORDER]}::text[], p.source), p.received_at DESC, p.id DESC`;
}

const noOdds = (): GridRow["odds"] =>
  Object.fromEntries(gridColumns.map((column) => [column, null])) as GridRow["odds"];

export const createPrismaMatchGrid = (db: Db): MatchGridReader => ({
  list: async (page) => {
    const fixtures = await listFixtures(db, page);
    if (fixtures.length === 0) return [];
    const prices = await listPrices(
      db,
      fixtures.map((fixture) => fixture.id),
      page.asOf,
    );
    const odds = new Map(fixtures.map((fixture) => [fixture.id, noOdds()]));
    for (const price of prices) {
      const column = columnByKey.get(keyOf(price.market, price.line, price.outcome));
      const row = odds.get(price.fixtureId);
      if (column && row) row[column] = price.price;
    }
    return fixtures.map((fixture) => ({
      id: fixture.id,
      kickoffAt: fixture.kickoffAt,
      championship: { id: fixture.championshipId, name: fixture.championshipName },
      home: { id: fixture.homeId, name: fixture.homeName },
      away: { id: fixture.awayId, name: fixture.awayName },
      result:
        fixture.homeGoals === null || fixture.awayGoals === null
          ? null
          : { homeGoals: fixture.homeGoals, awayGoals: fixture.awayGoals },
      odds: odds.get(fixture.id) ?? noOdds(),
    }));
  },
});
