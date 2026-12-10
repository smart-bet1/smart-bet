import { randomUUID } from "node:crypto";
import { type MatchGridPage, matchGridCursor, matchGridPageSchema } from "@smart-bet/contracts";
import { ACCESS_EXPIRED, GRID_COLUMNS, type GridColumn } from "@smart-bet/core";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createAccessFixtures,
  createTestApp,
  NOW,
  SMALL_SAMPLE_THRESHOLD,
  WEB_ORIGIN,
} from "./test-access.ts";

const databaseUrl = loadConfigOrExit().databaseUrl;
const testApp = createTestApp({ databaseUrl });
const { db } = testApp;
const { call, createSignedIn } = await createAccessFixtures(testApp, "matches", WEB_ORIGIN);
const user = await createSignedIn("user");

// Other suites share the database: every query here is scoped to this run's championship.
const championshipId = randomUUID();
const otherChampionshipId = randomUUID();
const pagingChampionship = randomUUID();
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
    prices: [{ column: "home", price: "2.0990" }],
    result: [1, 1, 120],
  });
  ids.highEdge = await fixture(day(3), {
    away: teamC,
    prices: [{ column: "home", price: "2.1010" }],
    result: [0, 2, 120],
  });
  ids.above = await fixture(day(4), {
    home: teamC,
    prices: [{ column: "home", price: "2.1011" }],
    result: [0, 0, 120],
  });
  ids.below = await fixture(day(5), {
    prices: [{ column: "home", price: "2.0989" }],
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
    where: { id: { in: [championshipId, otherChampionshipId, pagingChampionship] } },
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
  it("lists settled matches newest first as of now, with asOf and the small-sample threshold", async () => {
    const result = await page();

    expect(result.asOf).toBe(NOW.toISOString());
    expect(result.smallSampleThreshold).toBe(SMALL_SAMPLE_THRESHOLD);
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
    "matches home odds %s within 0.001, both ends included, on the shown price",
    async (home) => {
      expect(idsOf(await page({ home }))).toEqual([ids.highEdge, ids.lowEdge, ids.exact]);
    },
  );

  it("needs every odds filter to match", async () => {
    expect(idsOf(await page({ home: "2.1", draw: "3,4" }))).toEqual([ids.exact]);
    expect(idsOf(await page({ home: "2.1", draw: "3.5" }))).toEqual([]);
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
      seen.push(...idsOf(result));
      cursor = result.nextCursor;
    } while (cursor);

    expect(seen).toEqual(settledInOrder());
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
    const cursor = first.nextCursor ?? "";
    const second = await page({ ...scope, cursor });
    expect(second.asOf).toBe(asOf);
    expect(idsOf(second)).toEqual([old]);
    expect(second.nextCursor).toBeNull();

    expect(idsOf(await page({ championshipId: pagingChampionship }))).toEqual([settled, late, old]);
    expect((await get({ ...scope, cursor, asOf: NOW.toISOString() })).status).toBe(400);
    expect((await get({ ...scope, cursor, asOf })).status).toBe(200);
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
        AND sp.price BETWEEN 2.099 AND 2.101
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

describe("while the matchGrid flag is off", () => {
  const off = createTestApp({ databaseUrl, matchGridOn: false });
  afterAll(() => off.db.$disconnect());

  it("answers 404, even to a signed-in user", async () => {
    const res = await off.app.request("/api/matches", {
      headers: { cookie: user.cookie, origin: WEB_ORIGIN },
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: "NOT_FOUND", message: "Not found" });
  });
});
