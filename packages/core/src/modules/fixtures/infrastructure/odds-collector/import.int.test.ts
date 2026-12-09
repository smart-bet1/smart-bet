import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfigOrExit } from "../../../../platform/config/index.ts";
import { createDb } from "../../../../platform/db/index.ts";
import { captureLogs } from "../../../../platform/logger/index.ts";
import { priceAvailableAt, resultAvailableAt } from "../../domain/availability.ts";
import { createFixtures } from "../../index.ts";
import { createOddsCollectorReader } from "./reader.ts";

const db = createDb(loadConfigOrExit().databaseUrl);
afterAll(() => db.$disconnect());
const importOdds = createFixtures({ db }).collectedOdds.run;

// Names no other test uses: the canonical tables are shared with other test files.
// An allow-listed competition; no other test file uses it.
const LEAGUE = "premier-league-england";
const TEAMS: [string, string, string, string] = [
  "Test OC Newcastle Utd",
  "Test OC Arsenal",
  "Test OC Newcastle United",
  "Test OC Fulham",
];
const KICKOFF = new Date("2025-01-04T15:00:00Z");
const UPCOMING = new Date("2026-12-20T15:00:00Z");

beforeAll(async () => {
  const ddl = readFileSync(new URL("./collector-schema.sql", import.meta.url), "utf8")
    .replace(/^--.*$/gm, "")
    .split(/;\s*\n/)
    .map((statement) => statement.trim())
    .filter(Boolean);
  for (const statement of ddl) await db.$executeRawUnsafe(statement);
});

beforeEach(async () => {
  // The collector's fixture IDs, and the provider IDs 9001-9009 this file uses.
  const fixtures = (
    await db.fixtureRef.findMany({
      where: {
        OR: [
          { source: "odds_collector" },
          { source: "primatips", externalId: { startsWith: "900" } },
        ],
      },
      select: { fixtureId: true },
    })
  ).map((ref) => ref.fixtureId);
  await db.oddsPrice.deleteMany({ where: { fixtureId: { in: fixtures } } });
  await db.fixtureResult.deleteMany({ where: { fixtureId: { in: fixtures } } });
  await db.fixtureRef.deleteMany({ where: { fixtureId: { in: fixtures } } });
  await db.fixture.deleteMany({ where: { id: { in: fixtures } } });
  const teams = await db.teamAlias.findMany({ where: { sourceName: { in: TEAMS } } });
  await db.teamAlias.deleteMany({ where: { sourceName: { in: TEAMS } } });
  await db.team.deleteMany({ where: { id: { in: teams.map((alias) => alias.teamId) } } });
  const leagues = await db.championshipAlias.findMany({ where: { sourceName: LEAGUE } });
  await db.championshipAlias.deleteMany({ where: { sourceName: LEAGUE } });
  await db.championship.deleteMany({
    where: { id: { in: leagues.map((alias) => alias.championshipId) } },
  });
  await db.collectedCaptureImport.deleteMany({});
  await db.$executeRawUnsafe(
    "TRUNCATE odds_collector.odds, odds_collector.fixture_capture, odds_collector.fixture RESTART IDENTITY CASCADE",
  );
});

type Capture = {
  /** An explicit ID, as when a lower one commits after a higher one. */
  id?: bigint;
  fixture: string;
  url: string;
  kickoff: Date | null;
  received: Date;
  home?: string;
  away?: string;
  goals?: [number, number];
  bookmaker?: string;
  phase?: string;
  odds: [string, string, string, string][];
};

async function fixture(externalId: string): Promise<string> {
  const [row] = await db.$queryRaw<{ id: string }[]>`
    INSERT INTO odds_collector.fixture (provider, external_id) VALUES ('primatips', ${externalId})
    RETURNING id::text`;
  return (row as { id: string }).id;
}

async function capture(c: Capture): Promise<bigint> {
  const [row] = await db.$queryRaw<{ id: bigint }[]>`
    INSERT INTO odds_collector.fixture_capture (id, fixture_id, source_url, competition, bookmaker,
      quote_phase, fixture_date, kickoff_at, home_team, away_team, home_goals, away_goals,
      capture_kind, capture_key, received_at)
    VALUES (COALESCE(${c.id ?? null}::bigint, nextval(pg_get_serial_sequence('odds_collector.fixture_capture', 'id'))),
      ${c.fixture}::uuid, ${c.url}, ${LEAGUE}, ${c.bookmaker ?? null}, ${c.phase ?? null},
      ${c.kickoff ?? c.received}::date, ${c.kickoff}, ${c.home ?? TEAMS[0]}, ${c.away ?? TEAMS[1]},
      ${c.goals?.[0] ?? null}, ${c.goals?.[1] ?? null}, 'archive', ${crypto.randomUUID()},
      ${c.received})
    RETURNING id`;
  const id = (row as { id: bigint }).id;
  for (const [market, line, selection, price] of c.odds)
    await db.$executeRaw`
      INSERT INTO odds_collector.odds (capture_id, market, line, selection, price)
      VALUES (${id}, ${market}, ${line}, ${selection}, ${price}::numeric)`;
  return id;
}

async function seed() {
  const played = await fixture("9001");
  const upcoming = await fixture("9002");
  const archive = await capture({
    fixture: played,
    url: "https://primatips.com/tip/newcastle-arsenal-9001",
    kickoff: KICKOFF,
    received: new Date("2026-12-01T10:00:00Z"),
    goals: [2, 1],
    odds: [
      ["1x2", "", "home", "2.1"],
      ["1x2", "", "draw", "3.4"],
      ["1x2", "", "away", "3.55"],
      ["totals", "2.5", "over", "1.8"],
    ],
  });
  const closing = await capture({
    fixture: played,
    url: "https://www.oddshistory.io/football/england/newcastle-arsenal",
    kickoff: KICKOFF,
    received: new Date("2026-12-01T11:00:00Z"),
    home: TEAMS[2],
    goals: [2, 1],
    bookmaker: "pinnacle",
    phase: "closing",
    odds: [
      ["asian_handicap", "0", "home", "1.95"],
      ["asian_handicap", "0", "away", "1.93"],
    ],
  });
  const early = await capture({
    fixture: upcoming,
    url: "https://primatips.com/tip/fulham-arsenal-9002",
    kickoff: UPCOMING,
    received: new Date("2026-12-05T08:00:00Z"),
    home: TEAMS[3],
    odds: [["btts", "", "yes", "1.7"]],
  });
  const noKickoff = await capture({
    fixture: upcoming,
    url: "https://primatips.com/tip/fulham-arsenal-9002",
    kickoff: null,
    received: new Date("2026-12-05T09:00:00Z"),
    home: TEAMS[3],
    odds: [["btts", "", "no", "2.1"]],
  });
  return { played, upcoming, archive, closing, early, noKickoff };
}

const ours = () => db.fixtureRef.findMany({ where: { source: "odds_collector" } });

describe("importing from the ingestion service", () => {
  it("maps fixtures, teams, results and prices, with availableAt per ADR-011", async () => {
    const ids = await seed();
    const { log, records } = captureLogs("worker");
    const before = Date.now();

    const summary = await importOdds(log);

    expect(summary).toEqual({
      captures: 3,
      rejected: 1,
      fixtures: 2,
      prices: 7,
      results: 1,
      championships: 1,
      teams: 3,
    });
    expect(records().filter((line) => line.msg === "team created")).toHaveLength(3);
    const played = await db.fixture.findFirstOrThrow({
      where: { refs: { some: { source: "odds_collector", externalId: ids.played } } },
      include: { homeTeam: true, awayTeam: true, championship: true, refs: true },
    });
    // Names come from the provider's captures, not from Odds History's "Newcastle United".
    expect(played.homeTeam.name).toBe(TEAMS[0]);
    expect(played.awayTeam.name).toBe(TEAMS[1]);
    expect(played.championship.name).toBe(LEAGUE);
    expect(played.kickoffAt).toEqual(KICKOFF);
    expect(played.refs.map((ref) => [ref.source, ref.externalId]).sort()).toEqual(
      [
        ["odds_collector", ids.played],
        ["primatips", "9001"],
      ].sort(),
    );

    const prices = await db.oddsPrice.findMany({
      where: { fixtureId: played.id },
      orderBy: [{ market: "asc" }, { outcome: "asc" }],
    });
    // Archived prices arrived after kickoff: known at kickoff, not before.
    for (const price of prices) {
      expect(price.availableAt).toEqual(priceAvailableAt(price.receivedAt, KICKOFF));
      expect(price.availableAt).toEqual(KICKOFF);
    }
    expect(prices.find((p) => p.market === "1x2" && p.outcome === "away")).toMatchObject({
      line: "",
      source: "primatips",
      bookmaker: null,
      sourceRecord: `odds_collector:capture:${ids.archive}`,
      receivedAt: new Date("2026-12-01T10:00:00Z"),
    });
    expect(prices.find((p) => p.market === "1x2" && p.outcome === "away")?.price.toFixed(4)).toBe(
      "3.5500",
    );
    expect(prices.find((p) => p.market === "asian_handicap" && p.outcome === "home")).toMatchObject(
      { line: "0", source: "odds_history", bookmaker: "pinnacle" },
    );
    expect(prices[0]?.importedAt.getTime()).toBeGreaterThanOrEqual(before - 1_000);

    const results = await db.fixtureResult.findMany({ where: { fixtureId: played.id } });
    // Received long after the match: known once it could have ended.
    const final = resultAvailableAt(new Date("2026-12-01T10:00:00Z"), KICKOFF);
    expect(final).toEqual(new Date("2025-01-04T18:00:00Z"));
    // Only the provider's own page gives the result; Odds History's score is not taken.
    expect(
      results.map((r) => [r.source, r.homeGoals, r.awayGoals, r.availableAt, r.sourceUrl]),
    ).toEqual([["primatips", 2, 1, final, "https://primatips.com/tip/newcastle-arsenal-9001"]]);

    // A price received before kickoff is known from when it was received.
    const upcoming = await db.oddsPrice.findMany({
      where: { fixture: { refs: { some: { externalId: ids.upcoming } } } },
    });
    expect(upcoming).toHaveLength(1);
    expect(upcoming[0]?.availableAt).toEqual(new Date("2026-12-05T08:00:00Z"));

    expect(records()).toContainEqual(
      expect.objectContaining({ captureId: String(ids.noKickoff), reason: "no kickoff" }),
    );
  });

  it("adds and creates nothing on a second run, and takes a later capture", async () => {
    const ids = await seed();
    const { log } = captureLogs("worker", "silent");
    const run = importOdds;
    await run(log);
    // Only this import's rows: other test files write to the same tables at the same time.
    const imported = { sourceRecord: { startsWith: "odds_collector:capture:" } };
    const counts = async () => [
      await db.oddsPrice.count({ where: imported }),
      await db.fixtureResult.count({ where: imported }),
    ];
    const first = await counts();

    // The rejection for no kickoff is final, so nothing is read again.
    expect(await run(log)).toEqual({
      captures: 0,
      rejected: 0,
      fixtures: 0,
      prices: 0,
      results: 0,
      championships: 0,
      teams: 0,
    });
    expect(await counts()).toEqual(first);

    await capture({
      fixture: ids.upcoming,
      url: "https://primatips.com/tip/fulham-arsenal-9002",
      kickoff: new Date("2026-12-21T15:00:00Z"),
      received: new Date("2026-12-06T08:00:00Z"),
      home: TEAMS[3],
      odds: [["btts", "", "yes", "1.75"]],
    });
    expect(await run(log)).toMatchObject({ captures: 1, fixtures: 0, prices: 1 });
    // The fixture carries its latest known kickoff.
    const upcoming = await db.fixture.findFirstOrThrow({
      where: { refs: { some: { externalId: ids.upcoming } } },
    });
    expect(upcoming.kickoffAt).toEqual(new Date("2026-12-21T15:00:00Z"));
    for (const price of await db.oddsPrice.findMany({ where: { fixtureId: upcoming.id } }))
      expect(price.availableAt).toEqual(priceAvailableAt(price.receivedAt, upcoming.kickoffAt));
    expect(await ours()).toHaveLength(2);
  });

  it("refuses a kickoff move past a stored result, and imports the rest of the batch", async () => {
    const ids = await seed();
    const { log, records } = captureLogs("worker");
    const run = importOdds;
    await run(log);
    // The played fixture's result was received 2026-12-01; a kickoff after that would leave a
    // result taken before the match.
    const moved = await capture({
      fixture: ids.played,
      url: "https://primatips.com/tip/newcastle-arsenal-9001",
      kickoff: new Date("2026-12-02T15:00:00Z"),
      received: new Date("2026-12-01T12:00:00Z"),
      odds: [["1x2", "", "home", "2.2"]],
    });
    const other = await capture({
      fixture: ids.upcoming,
      url: "https://primatips.com/tip/fulham-arsenal-9002",
      kickoff: UPCOMING,
      received: new Date("2026-12-06T08:00:00Z"),
      home: TEAMS[3],
      odds: [["btts", "", "no", "2.05"]],
    });

    expect(await run(log)).toMatchObject({ captures: 1, rejected: 1, prices: 1 });
    const played = await db.fixture.findFirstOrThrow({
      where: { refs: { some: { externalId: ids.played } } },
    });
    expect(played.kickoffAt).toEqual(KICKOFF);
    expect(
      await db.oddsPrice.count({ where: { sourceRecord: `odds_collector:capture:${moved}` } }),
    ).toBe(0);
    expect(
      await db.oddsPrice.count({ where: { sourceRecord: `odds_collector:capture:${other}` } }),
    ).toBe(1);
    expect(records()).toContainEqual(
      expect.objectContaining({
        level: "error",
        captureId: String(moved),
        reason: "kickoff move refused: a result was received by the new kickoff",
        retryable: true,
        issues: {
          fixtureId: played.id,
          kickoffAt: KICKOFF.toISOString(),
          newKickoffAt: "2026-12-02T15:00:00.000Z",
        },
      }),
    );
    // Retryable: read again next run, and refused again while the result stands.
    expect(await run(log)).toMatchObject({ captures: 0, prices: 0 });
    expect(
      await db.collectedCaptureImport.findUniqueOrThrow({ where: { captureId: moved } }),
    ).toMatchObject({
      outcome: "rejected",
      retryable: true,
      issues: { fixtureId: played.id, newKickoffAt: "2026-12-02T15:00:00.000Z" },
    });
  });

  it("rejects a capture in any phase other than pre-match closing", async () => {
    // The collector's own CHECK allows only 'closing'; the adapter must hold even if that changes.
    await db.$executeRawUnsafe(
      "ALTER TABLE odds_collector.fixture_capture DROP CONSTRAINT fixture_capture_quote_phase_check",
    );
    try {
      const played = await fixture("9003");
      await capture({
        fixture: played,
        url: "https://primatips.com/tip/newcastle-arsenal-9003",
        kickoff: KICKOFF,
        received: new Date("2026-12-01T10:00:00Z"),
        odds: [["1x2", "", "home", "2.0"]],
      });
      const live = await capture({
        fixture: played,
        url: "https://primatips.com/tip/newcastle-arsenal-9003",
        kickoff: KICKOFF,
        received: new Date("2026-12-01T10:30:00Z"),
        phase: "live",
        odds: [["1x2", "", "home", "1.4"]],
      });
      const { log, records } = captureLogs("worker");

      expect(await importOdds(log)).toMatchObject({
        captures: 1,
        rejected: 1,
        prices: 1,
      });
      expect(records()).toContainEqual(
        expect.objectContaining({ captureId: String(live), reason: "unsupported quote phase" }),
      );
      expect(records()).toContainEqual(
        expect.objectContaining({ level: "error", captureId: String(live), retryable: true }),
      );
      // Schema drift: read again on every run until the import is extended.
      expect(await importOdds(log)).toMatchObject({ captures: 0, rejected: 1 });
    } finally {
      await db.$executeRawUnsafe("TRUNCATE odds_collector.fixture_capture CASCADE");
      await db.$executeRawUnsafe(
        "ALTER TABLE odds_collector.fixture_capture ADD CONSTRAINT fixture_capture_quote_phase_check CHECK (quote_phase IN ('closing'))",
      );
    }
  });

  it("imports a lower capture ID that commits after a higher one was imported", async () => {
    const played = await fixture("9004");
    const base = {
      fixture: played,
      url: "https://primatips.com/tip/newcastle-arsenal-9004",
      kickoff: KICKOFF,
      received: new Date("2026-12-01T10:00:00Z"),
    };
    await capture({ ...base, id: 500n, odds: [["1x2", "", "home", "2.0"]] });
    const { log } = captureLogs("worker", "silent");
    expect(await importOdds(log)).toMatchObject({ captures: 1, prices: 1 });

    await capture({ ...base, id: 50n, odds: [["1x2", "", "draw", "3.3"]] });
    expect(await importOdds(log)).toMatchObject({ captures: 1, rejected: 0, prices: 1 });
    expect(await importOdds(log)).toMatchObject({ captures: 0, rejected: 0 });
  });

  it("imports a retryable rejection once its cause is gone", async () => {
    const played = await fixture("9005");
    const received = new Date("2026-12-01T10:00:00Z");
    const closing = await capture({
      fixture: played,
      url: "https://www.oddshistory.io/football/england/newcastle-arsenal-9005",
      kickoff: KICKOFF,
      received,
      bookmaker: "pinnacle",
      phase: "closing",
      odds: [["asian_handicap", "0", "home", "1.95"]],
    });
    const { log, records } = captureLogs("worker");
    expect(await importOdds(log)).toMatchObject({ captures: 0, rejected: 1 });
    expect(records()).toContainEqual(
      expect.objectContaining({
        captureId: String(closing),
        reason: "no provider capture with a kickoff for the fixture",
        retryable: true,
      }),
    );

    await capture({
      fixture: played,
      url: "https://primatips.com/tip/newcastle-arsenal-9005",
      kickoff: KICKOFF,
      received,
      odds: [["1x2", "", "home", "2.0"]],
    });
    expect(await importOdds(log)).toMatchObject({ captures: 2, rejected: 0, prices: 2 });
    expect(
      await db.collectedCaptureImport.findUniqueOrThrow({ where: { captureId: closing } }),
    ).toMatchObject({ outcome: "imported", reason: null, retryable: false });
  });

  it("rejects a capture whose provider and collector IDs name different fixtures", async () => {
    const collector = await fixture("9006");
    const base = {
      fixture: collector,
      url: "https://primatips.com/tip/newcastle-arsenal-9006",
      kickoff: KICKOFF,
      received: new Date("2026-12-01T10:00:00Z"),
    };
    await capture({ ...base, odds: [["1x2", "", "home", "2.0"]] });
    const { log, records } = captureLogs("worker");
    await importOdds(log);
    const ours = await db.fixture.findFirstOrThrow({
      where: { refs: { some: { externalId: collector } } },
    });
    // Another fixture now holds the provider's ID, as a second writer might have made it.
    await db.fixtureRef.delete({
      where: { source_externalId: { source: "primatips", externalId: "9006" } },
    });
    await db.fixture.create({
      data: {
        championshipId: ours.championshipId,
        homeTeamId: ours.homeTeamId,
        awayTeamId: ours.awayTeamId,
        kickoffAt: KICKOFF,
        refs: { create: { source: "primatips", externalId: "9006" } },
      },
    });
    const later = await capture({
      ...base,
      received: new Date("2026-12-01T11:00:00Z"),
      odds: [["1x2", "", "draw", "3.3"]],
    });

    expect(await importOdds(log)).toMatchObject({ captures: 0, rejected: 1, prices: 0 });
    expect(records()).toContainEqual(
      expect.objectContaining({
        level: "error",
        captureId: String(later),
        reason: "fixture refs point to different fixtures",
        retryable: false,
      }),
    );
    expect(await importOdds(log)).toMatchObject({ captures: 0, rejected: 0 });
  });

  it("reads only the odds of the batch's own captures", async () => {
    const ids = await seed();
    const { log } = captureLogs("worker", "silent");
    await importOdds(log);
    const added = await capture({
      fixture: ids.upcoming,
      url: "https://primatips.com/tip/fulham-arsenal-9002",
      kickoff: UPCOMING,
      received: new Date("2026-12-06T08:00:00Z"),
      home: TEAMS[3],
      odds: [
        ["btts", "", "yes", "1.75"],
        ["btts", "", "no", "2.0"],
      ],
    });
    // Counts the rows each odds query returns, through the reader's own database calls.
    let oddsRowsRead = 0;
    const counting = new Proxy(db, {
      get(target, property, receiver) {
        if (property !== "$queryRaw") return Reflect.get(target, property, receiver);
        return async (query: TemplateStringsArray, ...values: unknown[]) => {
          const rows = (await target.$queryRaw(query, ...values)) as unknown[];
          if (query.join("").includes("FROM odds_collector.odds")) oddsRowsRead += rows.length;
          return rows;
        };
      },
    });

    const batch = await createOddsCollectorReader(counting).read(0n, 500);
    expect(batch.captures.map((c) => c.captureId)).toEqual([added]);
    expect(oddsRowsRead).toBe(2);
  });
});
