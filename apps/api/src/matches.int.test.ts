import { randomUUID } from "node:crypto";
import {
  type MatchGridColumn,
  type MatchGridPage,
  type MatchSummary,
  matchGridColumns,
  matchGridCursor,
  matchGridPageSchema,
  matchSummarySchema,
} from "@smart-bet/contracts";
import { ACCESS_EXPIRED, GRID_COLUMNS, type GridColumn } from "@smart-bet/core";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAccessFixtures, createTestApp, NOW, WEB_ORIGIN } from "./test-access.ts";

const databaseUrl = loadConfigOrExit().databaseUrl;
const testApp = createTestApp({ databaseUrl });
const { db } = testApp;
const { call, createSignedIn } = await createAccessFixtures(testApp, "matches", WEB_ORIGIN);
const user = await createSignedIn("user");

// Other suites share the database: every query here is scoped to this run's championship.
const championshipId = randomUUID();
const otherChampionshipId = randomUUID();
const pagingChampionship = randomUUID();
const backfillChampionship = randomUUID();
const summaryChampionship = randomUUID();
const twinsChampionship = randomUUID();
const [teamA, teamB, teamC] = [randomUUID(), randomUUID(), randomUUID()];
const fixtureIds: string[] = [];

const minute = (iso: string, minutes: number) => new Date(Date.parse(iso) + minutes * 60_000);

async function fixture(
  kickoff: string,
  options: {
    home?: string;
    away?: string;
    championship?: string;
    id?: string;
    prices?: { column: GridColumn; price: string; minutesBefore?: number }[];
    /** Score and when it was received, in minutes after kickoff. */
    result?: [number, number, number];
  } = {},
) {
  const id = options.id ?? randomUUID();
  fixtureIds.push(id);
  await db.fixture.create({
    data: {
      id,
      championshipId: options.championship ?? championshipId,
      homeTeamId: options.home ?? teamA,
      awayTeamId: options.away ?? teamB,
      kickoffAt: new Date(kickoff),
    },
  });
  // Written without availableAt, as the import writes them: the database sets it.
  await db.oddsPrice.createMany({
    data: (options.prices ?? []).map(({ column, price, minutesBefore = 600 }) => ({
      fixtureId: id,
      ...GRID_COLUMNS[column],
      price,
      source: "odds_history",
      sourceRecord: `test:${randomUUID()}`,
      receivedAt: minute(kickoff, -minutesBefore),
    })),
  });
  if (options.result) {
    const [homeGoals, awayGoals, after] = options.result;
    await db.fixtureResult.create({
      data: {
        fixtureId: id,
        homeGoals,
        awayGoals,
        source: "odds_history",
        sourceRecord: `test:${randomUUID()}`,
        receivedAt: minute(kickoff, after),
      },
    });
  }
  return id;
}

const day = (n: number) => `2025-03-0${n}T18:00:00.000Z`;
const ids: Record<string, string> = {};

beforeAll(async () => {
  await db.championship.createMany({
    data: [
      { id: championshipId, name: "Matches League" },
      { id: otherChampionshipId, name: "Other League" },
      { id: pagingChampionship, name: "Paging League" },
      { id: backfillChampionship, name: "Paging Backfill League" },
      { id: summaryChampionship, name: "Summary League" },
      { id: twinsChampionship, name: "Twins League" },
    ],
  });
  await db.team.createMany({
    data: [
      { id: teamA, name: "Alpha" },
      { id: teamB, name: "Beta" },
      { id: teamC, name: "Gamma" },
    ],
  });
  ids.exact = await fixture(day(1), {
    prices: [
      { column: "home", price: "2.1000" },
      { column: "draw", price: "3.4" },
      { column: "over2_5", price: "1.90" },
    ],
    result: [2, 1, 120],
  });
  // The same kickoff as `exact`: the ID decides the order.
  ids.sameKickoff = await fixture(day(1), {
    prices: [{ column: "home", price: "1.5" }],
    result: [0, 1, 120],
  });
  ids.lowEdge = await fixture(day(2), {
    home: teamB,
    away: teamA,
    prices: [{ column: "home", price: "2.1001" }],
    result: [1, 1, 120],
  });
  ids.highEdge = await fixture(day(3), {
    away: teamC,
    prices: [{ column: "home", price: "2.1999" }],
    result: [0, 2, 120],
  });
  ids.above = await fixture(day(4), {
    home: teamC,
    prices: [{ column: "home", price: "2.2000" }],
    result: [0, 0, 120],
  });
  ids.below = await fixture(day(5), {
    prices: [{ column: "home", price: "2.0999" }],
    result: [3, 3, 120],
  });
  ids.unsettled = await fixture(day(6), { prices: [{ column: "home", price: "2.1" }] });
  // Shown price 2.5: the earlier 2.1 no longer matches.
  ids.moved = await fixture(day(7), {
    prices: [
      { column: "home", price: "2.1", minutesBefore: 600 },
      { column: "home", price: "2.5", minutesBefore: 60 },
    ],
    result: [1, 0, 120],
  });
  ids.otherLeague = await fixture(day(1), {
    championship: otherChampionshipId,
    prices: [{ column: "home", price: "2.1" }],
    result: [1, 0, 120],
  });
});

afterAll(async () => {
  await db.oddsPrice.deleteMany({ where: { fixtureId: { in: fixtureIds } } });
  await db.fixtureResult.deleteMany({ where: { fixtureId: { in: fixtureIds } } });
  await db.fixture.deleteMany({ where: { id: { in: fixtureIds } } });
  await db.team.deleteMany({ where: { id: { in: [teamA, teamB, teamC] } } });
  await db.championship.deleteMany({
    where: {
      id: {
        in: [
          championshipId,
          otherChampionshipId,
          pagingChampionship,
          backfillChampionship,
          summaryChampionship,
          twinsChampionship,
        ],
      },
    },
  });
  await db.$disconnect();
});

const get = (query: Record<string, string>, cookie: string | null = user.cookie) =>
  call(`/api/matches?${new URLSearchParams({ championshipId, ...query })}`, {
    method: "GET",
    ...(cookie === null ? {} : { cookie }),
  });

async function page(query: Record<string, string> = {}): Promise<MatchGridPage> {
  const res = await get(query);
  expect(res.status).toBe(200);
  return matchGridPageSchema.parse(await res.json());
}

const idsOf = (result: MatchGridPage) => result.rows.map((row) => row.id);

/** Settled fixtures of the run, newest kickoff first, then by ID descending. */
const settledInOrder = () => {
  const firstDay = [ids.exact, ids.sameKickoff].sort().reverse() as string[];
  return [ids.moved, ids.below, ids.above, ids.highEdge, ids.lowEdge, ...firstDay];
};

describe("GET /api/matches", () => {
  it("lists settled matches newest first as of now, with asOf", async () => {
    const result = await page();

    expect(result.asOf).toBe(NOW.toISOString());
    expect(idsOf(result)).toEqual(settledInOrder());
    expect(result.nextCursor).toBeNull();
  });

  it("shows a row's teams, result, exact prices and how each outcome settled", async () => {
    const row = (await page()).rows.find((r) => r.id === ids.exact);

    expect(row).toMatchObject({
      kickoffAt: day(1),
      championship: { id: championshipId, name: "Matches League" },
      home: { id: teamA, name: "Alpha" },
      away: { id: teamB, name: "Beta" },
      result: { homeGoals: 2, awayGoals: 1 },
    });
    expect(row?.odds).toMatchObject({
      home: "2.1000",
      draw: "3.4000",
      over2_5: "1.9000",
      away: null,
    });
    expect(row?.outcomes).toMatchObject({
      home: "win",
      draw: "loss",
      over2_5: "win",
      bttsYes: "win",
      asianHome0: "win",
      asianAway0: "loss",
    });
  });

  it("voids asian handicap 0 on a draw", async () => {
    const row = (await page()).rows.find((r) => r.id === ids.lowEdge);
    expect(row?.outcomes).toMatchObject({ asianHome0: "void", asianAway0: "void" });
  });

  it.each(["2.1", "2,1", "2.10"])(
    "matches home odds %s from 2.1, included, to 2.2, excluded, on the shown price",
    async (home) => {
      expect(idsOf(await page({ home }))).toEqual([ids.highEdge, ids.lowEdge, ids.exact]);
    },
  );

  it("matches only the prices a value's decimals cover, its upper bound excluded", async () => {
    expect(idsOf(await page({ home: "2.1999" }))).toEqual([ids.highEdge]);
    expect(idsOf(await page({ home: "2.2" }))).toEqual([ids.above]);
  });

  it("needs every odds filter to match", async () => {
    const one = await page({ home: "2.1", draw: "3,4" });
    const empty = await page({ home: "2.1", draw: "3.5" });
    expect(idsOf(one)).toEqual([ids.exact]);
    expect(one.pageInfo).toEqual({ currentPage: 1, totalPages: 1 });
    expect(idsOf(empty)).toEqual([]);
    expect(empty.pageInfo).toBeNull();
  });

  it.each(["1", "abc", "2.1.1", "0,5", "2.12345"])(
    "answers 400 for odds %j, naming the column",
    async (value) => {
      const res = await get({ over2_5: value });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        code: "BAD_REQUEST",
        details: { over2_5: [expect.any(String)] },
      });
    },
  );

  it("filters a team by side", async () => {
    expect(idsOf(await page({ teamId: teamC, side: "home" }))).toEqual([ids.above]);
    expect(idsOf(await page({ teamId: teamC, side: "away" }))).toEqual([ids.highEdge]);
    expect(idsOf(await page({ teamId: teamC, side: "either" }))).toEqual([ids.above, ids.highEdge]);
    expect(idsOf(await page({ teamId: teamC }))).toEqual([ids.above, ids.highEdge]);
  });

  it("answers 400 for a side without a team", async () => {
    expect((await get({ side: "home" })).status).toBe(400);
  });

  it("filters kickoff from an instant, included, to one, not included", async () => {
    expect(idsOf(await page({ from: day(2), to: day(4) }))).toEqual([ids.highEdge, ids.lowEdge]);
    expect(idsOf(await page({ from: "2025-03-02", to: "2025-03-04" }))).toEqual([
      ids.highEdge,
      ids.lowEdge,
    ]);
  });

  it("filters by championship", async () => {
    const result = await page({ championshipId: otherChampionshipId });
    expect(idsOf(result)).toEqual([ids.otherLeague]);
  });

  it("shows a match only once its result is known as of asOf", async () => {
    const window = { from: day(1), to: day(2) };
    // The results arrived 120 minutes after kickoff; known only strictly after that.
    const before = await page({ ...window, asOf: minute(day(1), 120).toISOString() });
    const after = await page({ ...window, asOf: minute(day(1), 121).toISOString() });

    expect(idsOf(before)).toEqual([]);
    expect(before.asOf).toBe(minute(day(1), 120).toISOString());
    expect(idsOf(after).sort()).toEqual([ids.exact, ids.sameKickoff].sort());
  });

  it("pages through every match once, without gaps, ties included", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const result: MatchGridPage = await page({ limit: "2", ...(cursor ? { cursor } : {}) });
      expect(result.rows.length).toBeLessThanOrEqual(2);
      expect(result.pageInfo).toEqual({ currentPage: seen.length / 2 + 1, totalPages: 4 });
      seen.push(...idsOf(result));
      cursor = result.nextCursor;
    } while (cursor);

    expect(seen).toEqual(settledInOrder());
  });

  it("goes back page by page to the same rows, in the same order, ties included", async () => {
    const forward: MatchGridPage[] = [await page({ limit: "2" })];
    expect(forward[0]?.prevCursor).toBeNull();
    for (let next = forward[0]?.nextCursor; next; next = forward.at(-1)?.nextCursor)
      forward.push(await page({ limit: "2", cursor: next }));
    expect(forward.length).toBeGreaterThan(2);

    let shown = forward.at(-1);
    for (let index = forward.length - 2; index >= 0; index -= 1) {
      const before = shown?.prevCursor;
      expect(before).toEqual(expect.any(String));
      shown = await page({ limit: "2", before: before ?? "" });
      const expected = forward[index];
      expect(idsOf(shown)).toEqual(expected ? idsOf(expected) : []);
      expect(shown.asOf).toBe(expected?.asOf);
      expect(shown.pageInfo).toEqual(expected?.pageInfo);
      expect(shown.nextCursor).toBe(expected?.nextCursor);
      expect(shown.prevCursor === null).toBe(index === 0);
    }
  });

  it("answers 400 for cursor and before together", async () => {
    const { nextCursor } = await page({ limit: "2" });
    const res = await get({ cursor: nextCursor ?? "", before: nextCursor ?? "" });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ details: { before: [expect.any(String)] } });
  });

  it("reads every page as of the first page's moment", async () => {
    // Its own championship: newest first are `settled`, `late` and `old`. As of `asOf`, `late`'s
    // result is not yet known; by the test clock's now, it is.
    const kickoff = "2025-02-20T18:00:00.000Z";
    const late = await fixture(kickoff, { championship: pagingChampionship, result: [1, 0, 150] });
    const settled = await fixture(minute(kickoff, 10).toISOString(), {
      championship: pagingChampionship,
      result: [2, 0, 30],
    });
    const old = await fixture("2025-02-19T18:00:00.000Z", {
      championship: pagingChampionship,
      result: [0, 0, 120],
    });
    const asOf = minute(kickoff, 121).toISOString();
    const scope = { championshipId: pagingChampionship, limit: "1" };

    const first = await page({ ...scope, asOf });
    expect(idsOf(first)).toEqual([settled]);
    expect(first.pageInfo).toEqual({ currentPage: 1, totalPages: 2 });
    const cursor = first.nextCursor ?? "";
    const second = await page({ ...scope, cursor });
    expect(second.asOf).toBe(asOf);
    expect(idsOf(second)).toEqual([old]);
    expect(second.pageInfo).toEqual({ currentPage: 2, totalPages: 2 });
    expect(second.nextCursor).toBeNull();

    expect(idsOf(await page({ championshipId: pagingChampionship }))).toEqual([settled, late, old]);
    expect((await get({ ...scope, cursor, asOf: NOW.toISOString() })).status).toBe(400);
    expect((await get({ ...scope, cursor, asOf })).status).toBe(200);
  });

  it("keeps cursor rows and an accurate total when a backfill shifts page boundaries", async () => {
    const scope = { championshipId: backfillChampionship, limit: "2" };
    const add = (day: string) =>
      fixture(`2025-02-${day}T18:00:00.000Z`, {
        championship: backfillChampionship,
        result: [1, 0, 120],
      });
    const firstId = await add("04");
    const cursorId = await add("03");
    const olderId = await add("02");
    const lastId = await add("01");
    const first = await page(scope);
    expect(idsOf(first)).toEqual([firstId, cursorId]);
    expect(first.pageInfo).toEqual({ currentPage: 1, totalPages: 2 });

    await add("05");
    const unaligned = await page({ ...scope, cursor: first.nextCursor ?? "" });
    expect(idsOf(unaligned)).toEqual([olderId, lastId]);
    expect(unaligned.pageInfo).toEqual({ currentPage: null, totalPages: 3 });
    expect(unaligned.nextCursor).toBeNull();
    expect(unaligned.prevCursor).toEqual(expect.any(String));
  });

  it("answers 400 for an asOf later than now, given or in a cursor", async () => {
    const later = new Date(NOW.getTime() + 1).toISOString();
    const res = await get({ asOf: later });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "BAD_REQUEST",
      details: { asOf: [expect.any(String)] },
    });

    const cursor = matchGridCursor(later, { kickoffAt: day(1), id: ids.exact ?? "" });
    const paged = await get({ cursor });
    expect(paged.status).toBe(400);
    expect(await paged.json()).toMatchObject({ details: { cursor: [expect.any(String)] } });
    const back = await get({ before: cursor });
    expect(back.status).toBe(400);
    expect(await back.json()).toMatchObject({ details: { before: [expect.any(String)] } });

    expect((await get({ asOf: NOW.toISOString() })).status).toBe(200);
  });

  it("returns the rows a hand-written SQL query finds", async () => {
    const reference = await db.$queryRaw<
      { id: string; price: string; home: number; away: number }[]
    >`
      WITH shown_price AS (
        SELECT DISTINCT ON (p.fixture_id) p.fixture_id, p.price
        FROM odds_price p
        WHERE p.market = '1x2' AND p.line = '' AND p.outcome = 'home'
          AND p.available_at < ${NOW}::timestamptz
        ORDER BY p.fixture_id, p.available_at DESC,
          CASE p.source WHEN 'primatips' THEN 0 WHEN 'odds_history' THEN 1 END,
          p.received_at DESC, p.id
      ), shown_result AS (
        SELECT DISTINCT ON (r.fixture_id) r.fixture_id, r.home_goals, r.away_goals
        FROM fixture_result r
        WHERE r.available_at < ${NOW}::timestamptz
        ORDER BY r.fixture_id, r.available_at DESC,
          CASE r.source WHEN 'primatips' THEN 0 WHEN 'odds_history' THEN 1 END,
          r.received_at DESC, r.id
      )
      SELECT f.id::text AS id, sp.price::text AS price, sr.home_goals AS home,
        sr.away_goals AS away
      FROM fixture f
      JOIN shown_price sp ON sp.fixture_id = f.id
      JOIN shown_result sr ON sr.fixture_id = f.id
      WHERE f.championship_id = ${championshipId}::uuid
        AND sp.price >= 2.1 AND sp.price < 2.2
      ORDER BY f.kickoff_at DESC, f.id DESC`;

    const rows = (await page({ home: "2.1" })).rows;
    expect(reference.length).toBeGreaterThan(0);
    expect(
      rows.map((row) => ({
        id: row.id,
        price: row.odds.home,
        home: row.result.homeGoals,
        away: row.result.awayGoals,
      })),
    ).toEqual(reference);
  });

  it("lets an admin, whose access never ends, read it", async () => {
    const admin = await createSignedIn("admin");
    const res = await get({}, admin.cookie);
    expect(res.status).toBe(200);
    expect(idsOf(matchGridPageSchema.parse(await res.json()))).toEqual(settledInOrder());
  });

  it("answers 401 without a session", async () => {
    const res = await get({}, null);
    expect(res.status).toBe(401);
  });

  it("answers 403 ACCESS_EXPIRED once the user's access has ended", async () => {
    const expired = await createSignedIn("user");
    // The test app's clock is fixed at NOW: access ending then has ended.
    await db.user.update({ where: { id: expired.id }, data: { accessUntil: NOW } });

    const res = await get({}, expired.cookie);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(ACCESS_EXPIRED);
  });
});

/** A decimal string as an exact count of ten-thousandths, the precision of stored odds. */
function units(value: string): bigint {
  const [whole = "", fraction = ""] = value.replace("-", "").split(".");
  const magnitude = BigInt(whole) * 10_000n + BigInt(fraction.padEnd(4, "0"));
  return value.startsWith("-") ? -magnitude : magnitude;
}

/** A stake unit's profit in ten-thousandths, and which count the bet adds to. */
const betOf = {
  win: (price: string) => ({ profit: units(price) - 10_000n, count: "wins" as const }),
  loss: () => ({ profit: -10_000n, count: "losses" as const }),
  void: () => ({ profit: 0n, count: "voids" as const }),
};

/** One column's bets over rows given oldest first. */
function columnFromRows(rows: MatchGridPage["rows"], column: MatchGridColumn) {
  let total = 0n;
  const counts = { bets: 0, wins: 0, losses: 0, voids: 0 };
  const curve: { match: number[]; profit: bigint[] } = { match: [], profit: [] };
  rows.forEach((row, index) => {
    const price = row.odds[column];
    if (price === null || price === undefined) return;
    const bet = betOf[row.outcomes[column]](price);
    total += bet.profit;
    counts.bets += 1;
    counts[bet.count] += 1;
    curve.match.push(index);
    curve.profit.push(total);
  });
  return { ...counts, profit: total, equityCurve: curve };
}

/**
 * The summary worked out here from every page of GET /api/matches, with its own arithmetic:
 * profit in exact ten-thousandths, oldest kickoff first.
 */
async function summaryFromPages(query: Record<string, string>) {
  const rows: MatchGridPage["rows"] = [];
  let cursor: string | null = null;
  do {
    const result: MatchGridPage = await page({
      ...query,
      limit: "2",
      ...(cursor ? { cursor } : {}),
    });
    rows.push(...result.rows);
    cursor = result.nextCursor;
  } while (cursor);
  rows.reverse();
  const outcomes = Object.fromEntries(
    matchGridColumns.map((column) => [column, columnFromRows(rows, column)]),
  );
  return { matches: rows.map(({ id, kickoffAt }) => ({ id, kickoffAt })), outcomes };
}

const getSummary = (query: Record<string, string>, cookie: string | null = user.cookie) =>
  call(`/api/matches/summary?${new URLSearchParams({ championshipId, ...query })}`, {
    method: "GET",
    ...(cookie === null ? {} : { cookie }),
  });

async function summary(query: Record<string, string> = {}): Promise<MatchSummary> {
  const res = await getSummary(query);
  expect(res.status).toBe(200);
  return matchSummarySchema.parse(await res.json());
}

/** The summary with its profit in ten-thousandths, to compare with summaryFromPages. */
const inUnits = (result: MatchSummary) => ({
  matches: result.matches,
  outcomes: Object.fromEntries(
    Object.entries(result.outcomes).map(([column, outcome]) => [
      column,
      {
        ...outcome,
        profit: units(outcome.profit),
        equityCurve: {
          match: outcome.equityCurve.match,
          profit: outcome.equityCurve.profit.map(units),
        },
      },
    ]),
  ),
});

describe("GET /api/matches/summary", () => {
  const kickoff = (day: number, hour = 18) =>
    `2025-04-${String(day).padStart(2, "0")}T${hour}:00:00.000Z`;
  const summaryIds: Record<string, string> = {};

  beforeAll(async () => {
    const championship = summaryChampionship;
    // Asian handicap 0 at home: a win, a void on a draw, a loss, and a match with no price.
    summaryIds.win = await fixture(kickoff(1), {
      championship,
      prices: [
        { column: "asianHome0", price: "1.8500" },
        { column: "home", price: "2.10" },
      ],
      result: [2, 0, 120],
    });
    summaryIds.void = await fixture(kickoff(2), {
      championship,
      prices: [
        { column: "asianHome0", price: "1.9" },
        { column: "home", price: "2.6" },
      ],
      result: [1, 1, 120],
    });
    summaryIds.loss = await fixture(kickoff(3), {
      championship,
      home: teamC,
      prices: [
        { column: "asianHome0", price: "2.05" },
        { column: "home", price: "2.1" },
      ],
      result: [0, 1, 120],
    });
    summaryIds.noPrice = await fixture(kickoff(3), {
      championship,
      prices: [{ column: "home", price: "1.4" }],
      result: [3, 0, 120],
    });
  });

  it("sums flat-stake profit per column over every match, with asOf", async () => {
    const result = await summary({ championshipId: summaryChampionship });

    expect(result.asOf).toBe(NOW.toISOString());
    expect(result.matchCount).toBe(4);
    const sameKickoff = [summaryIds.loss, summaryIds.noPrice].sort();
    expect(result.matches.map((m) => m.id)).toEqual([
      summaryIds.win,
      summaryIds.void,
      ...sameKickoff,
    ]);
    const lossAt = result.matches.findIndex((m) => m.id === summaryIds.loss);
    // 1.85 − 1 = 0.85; the draw voids, 0; the loss, −1: −0.15.
    expect(result.outcomes.asianHome0).toEqual({
      bets: 3,
      wins: 1,
      losses: 1,
      voids: 1,
      profit: "-0.15",
      equityCurve: { match: [0, 1, lossAt], profit: ["0.85", "0.85", "-0.15"] },
    });
    expect(result.outcomes.away).toMatchObject({ bets: 0, profit: "0" });
  });

  it.each([
    ["every match", {}],
    ["an odds filter", { home: "2.1" }],
    ["two odds filters", { home: "2.1", draw: "3,4" }],
    ["a team on a side", { teamId: teamC, side: "home" }],
    ["a kickoff range", { from: day(2), to: day(5) }],
    ["an earlier asOf", { asOf: minute(day(5), 121).toISOString() }],
    ["another championship", { championshipId: summaryChampionship }],
    [
      "an odds filter in another championship",
      { championshipId: summaryChampionship, home: "2.1" },
    ],
  ])("equals the summary of every page of GET /api/matches, for %s", async (_, query) => {
    const expected = await summaryFromPages(query);
    const result = await summary(query);

    expect(inUnits(result)).toEqual(expected);
    expect(result.matchCount).toBe(expected.matches.length);
  });

  it("answers 400 for an asOf later than now, and for a side without a team", async () => {
    const later = new Date(NOW.getTime() + 1).toISOString();
    expect((await getSummary({ asOf: later })).status).toBe(400);
    expect((await getSummary({ side: "home" })).status).toBe(400);
    expect((await getSummary({ home: "1" })).status).toBe(400);
  });

  it("answers 401 without a session", async () => {
    expect((await getSummary({}, null)).status).toBe(401);
  });

  it("answers 403 ACCESS_EXPIRED once the user's access has ended", async () => {
    const expired = await createSignedIn("user");
    await db.user.update({ where: { id: expired.id }, data: { accessUntil: NOW } });

    const res = await getSummary({}, expired.cookie);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(ACCESS_EXPIRED);
  });
});

describe("a twins search", () => {
  const kickoff = (day: number) => `2025-05-${String(day).padStart(2, "0")}T18:00:00.000Z`;
  const twinIds: Record<string, string> = {};
  const oneXTwo = (home: string, draw: string, away: string | null) =>
    [
      { column: "home" as const, price: home },
      { column: "draw" as const, price: draw },
      ...(away === null ? [] : [{ column: "away" as const, price: away }]),
    ] satisfies { column: GridColumn; price: string }[];
  const twins = (query: Record<string, string> = {}) => ({
    championshipId: twinsChampionship,
    mode: "twins",
    ...query,
  });
  const given = { home: "2.100", draw: "3.40", away: "3.2" };

  beforeAll(async () => {
    const championship = twinsChampionship;
    twinIds.exact = await fixture(kickoff(1), {
      championship,
      prices: oneXTwo("2.1000", "3.4000", "3.2000"),
      result: [1, 0, 120],
    });
    twinIds.fourthDecimal = await fixture(kickoff(2), {
      championship,
      prices: oneXTwo("2.1004", "3.4005", "3.2009"),
      result: [0, 0, 120],
    });
    twinIds.nextThousandth = await fixture(kickoff(3), {
      championship,
      prices: oneXTwo("2.1010", "3.4000", "3.2000"),
      result: [0, 1, 120],
    });
    twinIds.missingAway = await fixture(kickoff(4), {
      championship,
      prices: oneXTwo("2.1000", "3.4000", null),
      result: [2, 2, 120],
    });
    // Shown 1X2 is 2.5 / 3.4 / 3.2: the earlier 2.1 is no longer what the match shows.
    twinIds.moved = await fixture(kickoff(5), {
      championship,
      prices: [
        ...oneXTwo("2.1000", "3.4000", "3.2000"),
        { column: "home", price: "2.5", minutesBefore: 60 },
      ],
      result: [3, 1, 120],
    });
    twinIds.nearMiss = await fixture(kickoff(6), {
      championship,
      prices: oneXTwo("1.7100", "3.6", "4.5"),
      result: [1, 2, 120],
    });
    twinIds.lowEdge = await fixture(kickoff(7), {
      championship,
      prices: oneXTwo("1.7000", "3.6", "4.5"),
      result: [1, 1, 120],
    });
    // 2.0995 truncates to 2.099: below 2.100, so not a twin of it.
    twinIds.belowTruncated = await fixture(kickoff(8), {
      championship,
      prices: oneXTwo("2.0995", "3.4", "3.2"),
      result: [2, 0, 120],
    });
    // Twin prices, but no result yet: neither the search nor the count takes it.
    twinIds.unsettled = await fixture(kickoff(9), {
      championship,
      prices: oneXTwo("2.1000", "3.4000", "3.2000"),
    });
  });

  it("finds the exact 1X2 twins, dropping the fourth decimal, on the shown prices", async () => {
    expect(idsOf(await page(twins(given)))).toEqual([twinIds.fourthDecimal, twinIds.exact]);
    expect(idsOf(await page(twins({ ...given, home: "2.099" })))).toEqual([twinIds.belowTruncated]);
    expect(idsOf(await page(twins({ home: "2.1005", draw: "3,4", away: "3.2009" })))).toEqual([
      twinIds.fourthDecimal,
      twinIds.exact,
    ]);
    expect(idsOf(await page(twins({ ...given, home: "2.101" })))).toEqual([twinIds.nextThousandth]);
  });

  it("tells 1.70 from 1.71", async () => {
    expect(idsOf(await page(twins({ home: "1.70", draw: "3.6", away: "4.5" })))).toEqual([
      twinIds.lowEdge,
    ]);
    expect(idsOf(await page(twins({ home: "1.71", draw: "3.6", away: "4.5" })))).toEqual([
      twinIds.nearMiss,
    ]);
  });

  it("matches a single market, a match missing the others included", async () => {
    expect(idsOf(await page(twins({ markets: "home", home: "2.1" })))).toEqual([
      twinIds.missingAway,
      twinIds.fourthDecimal,
      twinIds.exact,
    ]);
    expect(idsOf(await page(twins({ markets: "draw,away", draw: "3.6", away: "4.5" })))).toEqual([
      twinIds.lowEdge,
      twinIds.nearMiss,
    ]);
  });

  it("compares the price a match shows, not an earlier one", async () => {
    // `moved` once showed 2.1 / 3.4 / 3.2; its later home price, 2.5, is the one it shows.
    expect(idsOf(await page(twins({ ...given, home: "2.5" })))).toEqual([twinIds.moved]);
    expect(idsOf(await page(twins(given)))).not.toContain(twinIds.moved);
  });

  it.each([
    ["1X2, fourth decimal given", { home: "2.1005", draw: "3.4", away: "3.2" }],
    ["1X2 at 1.70", { home: "1.70", draw: "3.6", away: "4.5" }],
    ["1X2 at 1.71", { home: "1.71", draw: "3.6", away: "4.5" }],
    ["home alone", { markets: "home", home: "2.1" }],
    ["1X2 at 2.099", { home: "2.099", draw: "3.4", away: "3.2" }],
  ])(
    "returns the rows a hand-written SQL query finds, for %s",
    async (_, query: Record<string, string>) => {
      const wanted = ["home", "draw", "away"].filter((c) => query[c] !== undefined);
      const reference = await db.$queryRaw<{ id: string }[]>`
      WITH shown AS (
        SELECT DISTINCT ON (p.fixture_id, p.outcome) p.fixture_id, p.outcome, p.price
        FROM odds_price p
        WHERE p.market = '1x2' AND p.line = '' AND p.available_at < ${NOW}::timestamptz
        ORDER BY p.fixture_id, p.outcome, p.available_at DESC,
          CASE p.source WHEN 'primatips' THEN 0 WHEN 'odds_history' THEN 1 END,
          p.received_at DESC, p.id
      ), wanted AS (
        SELECT * FROM unnest(${wanted}::text[], ${wanted.map((c) => query[c])}::numeric[])
          AS w(outcome, value)
      )
      SELECT f.id::text AS id
      FROM fixture f
      WHERE f.championship_id = ${twinsChampionship}::uuid
        AND EXISTS (SELECT 1 FROM fixture_result r
          WHERE r.fixture_id = f.id AND r.available_at < ${NOW}::timestamptz)
        AND NOT EXISTS (SELECT 1 FROM wanted w WHERE NOT EXISTS (
          SELECT 1 FROM shown s WHERE s.fixture_id = f.id AND s.outcome = w.outcome
            AND trunc(s.price, 3) = trunc(w.value, 3)))
      ORDER BY f.kickoff_at DESC, f.id DESC`;

      expect(reference.length).toBeGreaterThan(0);
      const rows = (await page(twins(query))).rows;
      expect(rows.map((row) => ({ id: row.id }))).toEqual(reference);
    },
  );

  it("pins the 1X2 twins summary worked out by hand", async () => {
    // exact (1-0) then fourthDecimal (0-0), oldest first. Home: +1.1, −1. Draw: −1, +2.4005.
    // Away: −1, −1.
    const result = await summary(twins(given));
    expect(result.matchCount).toBe(2);
    expect(result.matches.map((m) => m.id)).toEqual([twinIds.exact, twinIds.fourthDecimal]);
    expect(result.outcomes.home).toMatchObject({ bets: 2, wins: 1, losses: 1, profit: "0.1" });
    expect(result.outcomes.draw).toMatchObject({ bets: 2, wins: 1, losses: 1, profit: "1.4005" });
    expect(result.outcomes.away).toMatchObject({ bets: 2, losses: 2, profit: "-2" });
  });

  it.each([
    // Settled only: the unsettled twin and the one below 2.100 are not counted.
    ["1X2", ["home", "draw", "away"], given, 2],
    ["home alone", ["home"], { home: "2.1" }, 3],
    ["draw and away", ["draw", "away"], { draw: "3.6", away: "4.5" }, 2],
    ["no twin", ["home", "draw", "away"], { ...given, home: "9.9" }, 0],
  ] as const)(
    "counts as many twins as the search finds, for %s",
    async (_, markets, odds, expected) => {
      const query = { ...(markets.length < 3 ? { markets: markets.join(",") } : {}), ...odds };
      const found = idsOf(await page(twins(query))).length;
      expect(found).toBe(expected);
      const count = await testApp.matchGrid.countTwins({
        asOf: NOW,
        markets,
        odds,
        filter: { championshipId: twinsChampionship },
      });
      expect(count).toBe(found);
    },
  );

  it("refuses to count with an invalid value or a market without one", async () => {
    const count = (odds: Record<string, string>) =>
      testApp.matchGrid.countTwins({ asOf: NOW, markets: ["home", "draw"], odds });
    await expect(count({ home: "1", draw: "3.4" })).rejects.toThrow(TypeError);
    await expect(count({ home: "2.1" })).rejects.toThrow(TypeError);
  });

  it("refuses to count as of a moment later than now", async () => {
    const later = new Date(NOW.getTime() + 1);
    await expect(
      testApp.matchGrid.countTwins({ asOf: later, markets: ["home"], odds: { home: "2.1" } }),
    ).rejects.toThrow(TypeError);
  });

  it.each([
    ["1X2 twins", twins(given)],
    ["single-market twins", twins({ markets: "home", home: "2.1" })],
    ["twins with no match", twins({ ...given, home: "9.9" })],
  ])("summarizes %s as every page of GET /api/matches does", async (_, query) => {
    const expected = await summaryFromPages(query);
    const result = await summary(query);

    expect(inUnits(result)).toEqual(expected);
    expect(result.matchCount).toBe(expected.matches.length);
  });

  it.each([
    ["a chosen market without a value", { home: "2.1", draw: "3.4" }, "away"],
    ["a value for another column", { ...given, over2_5: "1.9" }, "over2_5"],
    ["markets without mode=twins", { markets: "home", home: "2.1", mode: "corridor" }, "markets"],
  ])("answers 400 for %s, on the page and the summary", async (_, query, field) => {
    for (const res of [await get(twins(query)), await getSummary(twins(query))]) {
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ details: { [field]: [expect.any(String)] } });
    }
  });
});

describe("while the matchGrid flag is off", () => {
  const off = createTestApp({ databaseUrl, matchGridOn: false });
  afterAll(() => off.db.$disconnect());

  it.each(["/api/matches", "/api/matches/summary"])(
    "answers 404 at %s, even to a signed-in user",
    async (path) => {
      const res = await off.app.request(path, {
        headers: { cookie: user.cookie, origin: WEB_ORIGIN },
      });
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ code: "NOT_FOUND", message: "Not found" });
    },
  );
});
