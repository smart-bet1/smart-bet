import { Prisma } from "../../../generated/prisma/client.ts";
import type { Db } from "../../../platform/db/index.ts";
import type { GridPage, GridScope, MatchGridReader } from "../application/match-grid.ts";
import { GRID_COLUMNS, type GridColumn, type GridRow, gridColumns } from "../domain/match-grid.ts";
import { chooseShownPrices, chooseShownResults } from "../domain/record-choice.ts";

import { type CanonicalRead, canonicalRead } from "./canonical-read.ts";

/** A visible record as json_build_object writes it: timestamps arrive as ISO strings. */
type Visible = {
  source: string;
  sourcePriority: number | null;
  receivedAt: string;
  availableAt: string;
};
type VisiblePrice = Visible & { market: string; line: string; outcome: string; price: string };
type VisibleResult = Visible & { homeGoals: number; awayGoals: number };

type RecordsRow = {
  id: string;
  kickoffAt: Date;
  prices: VisiblePrice[];
  results: VisibleResult[];
};

type PageRow = RecordsRow & {
  championshipId: string;
  championshipName: string;
  homeId: string;
  homeName: string;
  awayId: string;
  awayName: string;
  newerMatches: number;
  totalMatches: number;
};

const keyOf = (market: string, line: string, outcome: string) =>
  JSON.stringify([market, line, outcome]);

const columnByKey = new Map<string, GridColumn>(
  gridColumns.map((column) => {
    const { market, line, outcome } = GRID_COLUMNS[column];
    return [keyOf(market, line, outcome), column];
  }),
);

const gridMarkets = gridColumns.map((column) => GRID_COLUMNS[column]);

/**
 * One price window filter, a corridor's or a twin's (domain/twins.ts). Candidates come from the
 * (market, line, outcome, price) index; then the price the column shows as of asOf must itself be
 * in the window, since a later price wins. The ORDER BY is chooseRecord's rule in SQL, so the
 * filter can run before the page is cut; the source CHECK constraint keeps every stored source
 * ranked.
 */
function priceFilter(
  tables: CanonicalRead,
  page: GridScope,
  filter: NonNullable<GridPage["filter"]["prices"]>[number],
  index: number,
) {
  const { market, line, outcome } = GRID_COLUMNS[filter.column];
  const { min, max, maxExcluded } = filter.window;
  const alias = Prisma.raw(`pf${index}`);
  const upTo = Prisma.raw(maxExcluded ? "<" : "<=");
  const join = Prisma.sql`CROSS JOIN LATERAL (
      SELECT p.price FROM ${tables.price} p
      WHERE p.fixture_id = f.id AND p.market = ${market} AND p.line = ${line}
        AND p.outcome = ${outcome} AND p.available_at < ${page.asOf}::timestamptz
      ORDER BY p.available_at DESC, ${tables.priority("p")},
        p.received_at DESC, p.id
      LIMIT 1) ${alias}`;
  const where = Prisma.sql`f.id IN (
      SELECT c.fixture_id FROM ${tables.price} c
      WHERE c.market = ${market} AND c.line = ${line} AND c.outcome = ${outcome}
        AND c.price >= ${min}::numeric AND c.price ${upTo} ${max}::numeric
        AND c.available_at < ${page.asOf}::timestamptz)
    AND ${alias}.price >= ${min}::numeric AND ${alias}.price ${upTo} ${max}::numeric`;
  return { join, where };
}

/** The team on the side asked for; either side when none is. */
function teamFilter(teamId: string, side: GridPage["filter"]["side"]): Prisma.Sql {
  const team = Prisma.sql`${teamId}::uuid`;
  if (side === "home") return Prisma.sql`f.home_team_id = ${team}`;
  if (side === "away") return Prisma.sql`f.away_team_id = ${team}`;
  return Prisma.sql`(f.home_team_id = ${team} OR f.away_team_id = ${team})`;
}

/**
 * The fixtures the filter matches, as a SELECT of their IDs, kickoff, championship and teams for
 * the CTE `matching`. With a cut, only one page of them, up to the limit: after the cursor in
 * grid order, or the nearest before `before`.
 */
function matchingFixtures(
  tables: CanonicalRead,
  scope: GridScope,
  cut?: Pick<GridPage, "cursor" | "before" | "limit">,
) {
  const { filter, asOf } = scope;
  const prices = (filter.prices ?? []).map((price, index) =>
    priceFilter(tables, scope, price, index),
  );
  const conditions: Prisma.Sql[] = prices.map((price) => price.where);
  if (filter.championshipId)
    conditions.push(Prisma.sql`f.championship_id = ${filter.championshipId}::uuid`);
  if (filter.teamId) conditions.push(teamFilter(filter.teamId, filter.side));
  if (filter.kickoffFrom)
    conditions.push(Prisma.sql`f.kickoff_at >= ${filter.kickoffFrom}::timestamptz`);
  if (filter.kickoffBefore)
    conditions.push(Prisma.sql`f.kickoff_at < ${filter.kickoffBefore}::timestamptz`);
  // The same visibility as the results read below, so every row kept has a result to show.
  if (filter.settledOnly)
    conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM ${tables.result} r
      WHERE r.fixture_id = f.id AND r.available_at < ${asOf}::timestamptz)`);
  if (cut?.cursor)
    conditions.push(
      Prisma.sql`(f.kickoff_at, f.id) < (${cut.cursor.kickoffAt}::timestamptz, ${cut.cursor.id}::uuid)`,
    );
  if (cut?.before)
    conditions.push(
      Prisma.sql`(f.kickoff_at, f.id) > (${cut.before.kickoffAt}::timestamptz, ${cut.before.id}::uuid)`,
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
  // Before a row, the nearest rows are the oldest of those newer than it; readPage restores
  // grid order.
  const direction = cut?.before ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  const order = cut
    ? Prisma.sql`ORDER BY f.kickoff_at ${direction}, f.id ${direction} LIMIT ${cut.limit}`
    : Prisma.empty;
  return Prisma.sql`
      SELECT f.id, f.kickoff_at, f.championship_id, f.home_team_id, f.away_team_id
      FROM ${tables.fixture} f ${joins}
      ${where}
      ${order}`;
}

/**
 * The `prices` and `results` columns: every grid price and result of `matching.id`
 * visible as of asOf, for the choice rule to pick from. Records are ordered by id, so a full tie
 * in the choice rule resolves the same way on every read.
 */
function visibleRecords(tables: CanonicalRead, asOf: Date): Prisma.Sql {
  return Prisma.sql`
      COALESCE((
        SELECT json_agg(json_build_object('market', p.market, 'line', p.line,
          'outcome', p.outcome, 'price', p.price::text, 'source', p.source,
          'receivedAt', p.received_at, 'availableAt', p.available_at, 'sourcePriority', ${tables.priority("p")}) ORDER BY p.id)
        FROM ${tables.price} p
        WHERE p.fixture_id = matching.id AND p.available_at < ${asOf}::timestamptz
          AND (p.market, p.line, p.outcome) IN (
            SELECT * FROM unnest(${gridMarkets.map((m) => m.market)}::text[],
              ${gridMarkets.map((m) => m.line)}::text[],
              ${gridMarkets.map((m) => m.outcome)}::text[]))
      ), '[]'::json) AS prices,
      COALESCE((
        SELECT json_agg(json_build_object('homeGoals', r.home_goals, 'awayGoals', r.away_goals,
          'source', r.source, 'receivedAt', r.received_at, 'availableAt', r.available_at,
          'sourcePriority', ${tables.priority("r")})
          ORDER BY r.id)
        FROM ${tables.result} r
        WHERE r.fixture_id = matching.id AND r.available_at < ${asOf}::timestamptz
      ), '[]'::json) AS results`;
}

/** The page's fixtures with every grid price and result visible as of asOf, in one statement. */
function readPage(db: Db, tables: CanonicalRead, page: GridPage): Promise<PageRow[]> {
  // The rows and both counts use one snapshot. Only the page reads names and visible records.
  return db.$queryRaw<PageRow[]>`
    WITH matching AS (${matchingFixtures(tables, page, page)}),
    first_row AS (
      SELECT id, kickoff_at FROM matching ORDER BY kickoff_at DESC, id DESC LIMIT 1
    ),
    position AS (
      SELECT counts.*
      FROM first_row
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS "totalMatches",
          (count(*) FILTER (
            WHERE (results.kickoff_at, results.id) > (first_row.kickoff_at, first_row.id)
          ))::int AS "newerMatches"
        FROM (${matchingFixtures(tables, page)}) results
      ) counts
    )
    SELECT matching.id::text AS id, matching.kickoff_at AS "kickoffAt",
      c.id::text AS "championshipId", c.name AS "championshipName",
      home.id::text AS "homeId", home.name AS "homeName",
      away.id::text AS "awayId", away.name AS "awayName",
      position."newerMatches", position."totalMatches",
      ${visibleRecords(tables, page.asOf)}
    FROM matching
    CROSS JOIN position
    JOIN ${tables.championship} c ON c.id = matching.championship_id
    JOIN ${tables.team} home ON home.id = matching.home_team_id
    JOIN ${tables.team} away ON away.id = matching.away_team_id
    ORDER BY matching.kickoff_at DESC, matching.id DESC`;
}

/** Every fixture the filter matches, with its visible grid prices and results, in one statement. */
function readAll(db: Db, tables: CanonicalRead, scope: GridScope): Promise<RecordsRow[]> {
  return db.$queryRaw<RecordsRow[]>`
    WITH matching AS (${matchingFixtures(tables, scope)})
    SELECT matching.id::text AS id, matching.kickoff_at AS "kickoffAt",
      ${visibleRecords(tables, scope.asOf)}
    FROM matching`;
}

/** How many fixtures the filter matches, from the same selection as readAll. */
async function countAll(db: Db, tables: CanonicalRead, scope: GridScope): Promise<number> {
  const [row] = await db.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count FROM (${matchingFixtures(tables, scope)}) matching`;
  return row?.count ?? 0;
}

// The choice groups by fixture; each row's records belong to its fixture.
const asCandidate =
  (fixtureId: string) =>
  <T extends Visible>(record: T) => ({
    ...record,
    fixtureId,
    receivedAt: new Date(record.receivedAt),
    availableAt: new Date(record.availableAt),
  });

function oddsOf(fixtureId: string, prices: VisiblePrice[]): GridRow["odds"] {
  const odds = Object.fromEntries(gridColumns.map((column) => [column, null])) as GridRow["odds"];
  for (const shown of chooseShownPrices(prices.map(asCandidate(fixtureId)))) {
    const column = columnByKey.get(keyOf(shown.market, shown.line, shown.outcome));
    // numeric(9,4) as text, so the price stays exact.
    if (column) odds[column] = shown.price;
  }
  return odds;
}

function resultOf(fixtureId: string, results: VisibleResult[]): GridRow["result"] {
  const [shown] = chooseShownResults(results.map(asCandidate(fixtureId)));
  return shown ? { homeGoals: shown.homeGoals, awayGoals: shown.awayGoals } : null;
}

export function createPrismaMatchGrid(db: Db, useCollector = false): MatchGridReader {
  const tables = canonicalRead(useCollector);
  return {
    count: (scope) => countAll(db, tables, scope),
    listAll: async (scope) =>
      (await readAll(db, tables, scope)).map((row) => ({
        id: row.id,
        kickoffAt: row.kickoffAt,
        result: resultOf(row.id, row.results),
        odds: oddsOf(row.id, row.prices),
      })),
    list: async (page) => {
      const records = await readPage(db, tables, page);
      const first = records[0];
      return {
        position: first
          ? { newerMatches: first.newerMatches, totalMatches: first.totalMatches }
          : null,
        rows: records.map((row) => ({
          id: row.id,
          kickoffAt: row.kickoffAt,
          championship: { id: row.championshipId, name: row.championshipName },
          home: { id: row.homeId, name: row.homeName },
          away: { id: row.awayId, name: row.awayName },
          result: resultOf(row.id, row.results),
          odds: oddsOf(row.id, row.prices),
        })),
      };
    },
  };
}
