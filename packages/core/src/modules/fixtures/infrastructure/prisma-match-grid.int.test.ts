import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfigOrExit } from "../../../platform/config/index.ts";
import { createDb } from "../../../platform/db/index.ts";
import { type GridPage, listMatchGrid } from "../application/match-grid.ts";
import { GRID_COLUMNS, type GridColumn, oddsFilterWindow } from "../domain/match-grid.ts";
import { createPrismaMatchGrid } from "./prisma-match-grid.ts";

const db = createDb(loadConfigOrExit().databaseUrl);
const reader = createPrismaMatchGrid(db);

// Other suites share the database: every query here is scoped to this run's championship.
const championshipId = randomUUID();
const otherChampionshipId = randomUUID();
const [teamA, teamB, teamC] = [randomUUID(), randomUUID(), randomUUID()];
const fixtureIds: string[] = [];

const at = (iso: string) => new Date(iso);
const minute = (iso: string, minutes: number) => new Date(at(iso).getTime() + minutes * 60_000);

beforeAll(async () => {
  await db.championship.createMany({
    data: [
      { id: championshipId, name: "Grid League" },
      { id: otherChampionshipId, name: "Other League" },
    ],
  });
  await db.team.createMany({
    data: [
      { id: teamA, name: "Alpha" },
      { id: teamB, name: "Beta" },
      { id: teamC, name: "Gamma" },
    ],
  });
});

afterAll(async () => {
  await db.oddsPrice.deleteMany({ where: { fixtureId: { in: fixtureIds } } });
  await db.fixtureResult.deleteMany({ where: { fixtureId: { in: fixtureIds } } });
  await db.fixture.deleteMany({ where: { id: { in: fixtureIds } } });
  await db.team.deleteMany({ where: { id: { in: [teamA, teamB, teamC] } } });
  await db.championship.deleteMany({
    where: { id: { in: [championshipId, otherChampionshipId] } },
  });
  await db.$disconnect();
});

async function fixture(
  kickoff: string,
  options: { home?: string; away?: string; championship?: string; id?: string } = {},
) {
  const id = options.id ?? randomUUID();
  fixtureIds.push(id);
  await db.fixture.create({
    data: {
      id,
      championshipId: options.championship ?? championshipId,
      homeTeamId: options.home ?? teamA,
      awayTeamId: options.away ?? teamB,
      kickoffAt: at(kickoff),
    },
  });
  return id;
}

// Rows are written without availableAt, as the import writes them: the database sets it, for a
// price the earlier of receivedAt and kickoff, for a result the earlier of receivedAt and
// kickoff + 3 h.
type PriceInput = { column: GridColumn; price: string; receivedAt: Date; source?: string };

async function prices(fixtureId: string, inputs: PriceInput[]) {
  await db.oddsPrice.createMany({
    data: inputs.map((input) => ({
      fixtureId,
      ...GRID_COLUMNS[input.column],
      price: input.price,
      source: input.source ?? "odds_history",
      sourceRecord: `test:${randomUUID()}`,
      receivedAt: input.receivedAt,
    })),
  });
}

async function result(fixtureId: string, homeGoals: number, awayGoals: number, receivedAt: Date) {
  await db.fixtureResult.create({
    data: {
      fixtureId,
      homeGoals,
      awayGoals,
      source: "odds_history",
      sourceRecord: `test:${randomUUID()}`,
      receivedAt,
    },
  });
}

const page = (overrides: Partial<GridPage> & { asOf: Date }): GridPage => ({
  limit: 50,
  ...overrides,
  filter: { championshipId, ...overrides.filter },
});

const rowOf = async (id: string, asOf: Date) => {
  const { rows } = await reader.list(page({ asOf }));
  return rows.find((row) => row.id === id);
};

describe("a grid row as of a moment", () => {
  const kickoff = "2025-03-01T18:00:00.000Z";
  let id: string;

  beforeAll(async () => {
    id = await fixture(kickoff);
    await prices(id, [
      { column: "home", price: "2.1000", receivedAt: minute(kickoff, -600) },
      { column: "home", price: "2.0500", receivedAt: minute(kickoff, -60) },
      { column: "draw", price: "3.4", receivedAt: minute(kickoff, -600) },
    ]);
    await result(id, 2, 1, minute(kickoff, 180));
  });

  it("shows the fixture with its championship, teams and kickoff", async () => {
    const row = await rowOf(id, minute(kickoff, -600));

    expect(row).toMatchObject({
      kickoffAt: at(kickoff),
      championship: { id: championshipId, name: "Grid League" },
      home: { id: teamA, name: "Alpha" },
      away: { id: teamB, name: "Beta" },
    });
  });

  it("shows no price or result before they became available", async () => {
    const row = await rowOf(id, minute(kickoff, -600));

    // availableAt equal to asOf is not yet known: the rule is strictly before.
    expect(row?.odds.home).toBeNull();
    expect(row?.odds.draw).toBeNull();
    expect(row?.result).toBeNull();
  });

  it("shows the latest price available then, as the exact stored decimal", async () => {
    expect((await rowOf(id, minute(kickoff, -599)))?.odds.home).toBe("2.1000");
    expect((await rowOf(id, minute(kickoff, -59)))?.odds.home).toBe("2.0500");
  });

  it("shows the result only once it is available", async () => {
    expect((await rowOf(id, minute(kickoff, 180)))?.result).toBeNull();
    expect((await rowOf(id, minute(kickoff, 181)))?.result).toEqual({ homeGoals: 2, awayGoals: 1 });
  });

  it("shows null, never zero, for a market with no price", async () => {
    const row = await rowOf(id, minute(kickoff, 181));

    expect(row?.odds).toMatchObject({
      away: null,
      over2_5: null,
      bttsYes: null,
      asianHome0: null,
      homeOrDraw: null,
    });
  });

  it("shows a corrected result once the correction is available", async () => {
    const corrected = await fixture(kickoff);
    await result(corrected, 1, 0, minute(kickoff, 100));
    await result(corrected, 1, 1, minute(kickoff, 150));

    expect((await rowOf(corrected, minute(kickoff, 120)))?.result).toEqual({
      homeGoals: 1,
      awayGoals: 0,
    });
    expect((await rowOf(corrected, minute(kickoff, 151)))?.result).toEqual({
      homeGoals: 1,
      awayGoals: 1,
    });
  });
});

describe("prices tied on availableAt", () => {
  const kickoff = "2025-03-02T18:00:00.000Z";
  // Received after kickoff, like the archive: every price is known at kickoff, so they tie.
  const archived = minute(kickoff, 10);
  const asOf = minute(kickoff, 1);

  it("go to the source that comes first in the source order", async () => {
    const id = await fixture(kickoff);
    await prices(id, [
      { column: "home", price: "1.9", receivedAt: archived, source: "odds_history" },
      { column: "home", price: "1.8", receivedAt: archived, source: "primatips" },
      { column: "away", price: "4.1", receivedAt: archived, source: "primatips" },
      { column: "away", price: "4.2", receivedAt: archived, source: "odds_history" },
    ]);

    const row = await rowOf(id, asOf);

    expect(row?.odds.home).toBe("1.8000");
    expect(row?.odds.away).toBe("4.1000");
  });

  it("from one source go to the latest received", async () => {
    const id = await fixture(kickoff);
    await prices(id, [
      { column: "home", price: "2.5", receivedAt: minute(kickoff, 10) },
      { column: "home", price: "2.6", receivedAt: minute(kickoff, 20) },
      { column: "home", price: "2.4", receivedAt: minute(kickoff, 5) },
    ]);

    expect((await rowOf(id, asOf))?.odds.home).toBe("2.6000");
  });
});

describe("an odds filter", () => {
  const kickoff = "2025-04-01T18:00:00.000Z";
  const asOf = minute(kickoff, 1);
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    for (const [name, price] of [
      ["below", "2.0999"],
      ["min", "2.1"],
      ["typed", "2.15"],
      ["max", "2.1999"],
      ["above", "2.2"],
      ["thousandthIn", "2.1579"],
      ["thousandthOut", "2.158"],
    ] as const) {
      const id = await fixture(kickoff, { championship: otherChampionshipId });
      ids[name] = id;
      await prices(id, [{ column: "home", price, receivedAt: minute(kickoff, -120) }]);
    }
    // Was in the window, then moved out of it: the later price decides.
    const moved = await fixture(kickoff, { championship: otherChampionshipId });
    ids.moved = moved;
    await prices(moved, [
      { column: "home", price: "2.1", receivedAt: minute(kickoff, -120) },
      { column: "home", price: "3.0", receivedAt: minute(kickoff, -10) },
    ]);
  });

  const windowOf = (value: string) => {
    const window = oddsFilterWindow(value);
    if (!window) throw new Error(`not an odds filter value: ${value}`);
    return window;
  };

  const matching = async (value: string, asOfMoment = asOf, column: GridColumn = "home") => {
    const { rows } = await reader.list({
      asOf: asOfMoment,
      limit: 50,
      filter: {
        championshipId: otherChampionshipId,
        prices: [{ column, window: windowOf(value) }],
      },
    });
    return rows.map((row) => row.id).sort();
  };

  it("keeps prices from the value, included, to a step of its last decimal more, excluded", async () => {
    const tenth = [ids.min, ids.typed, ids.max, ids.thousandthIn, ids.thousandthOut].sort();
    expect(await matching("2.1")).toEqual(tenth);
    expect(await matching("2.10")).toEqual(tenth);
    expect(await matching("2.15")).toEqual([ids.typed, ids.thousandthIn, ids.thousandthOut].sort());
    expect(await matching("2.157")).toEqual([ids.thousandthIn]);
    expect(await matching("2.1999")).toEqual([ids.max]);
    expect(await matching("2")).toEqual([ids.below, ...tenth, ids.above].sort());
  });

  it("applies to the price shown as of the moment, not to any stored price", async () => {
    expect(await matching("2.1", minute(kickoff, -60))).toEqual(
      [ids.min, ids.typed, ids.max, ids.thousandthIn, ids.thousandthOut, ids.moved].sort(),
    );
    expect(await matching("3")).toEqual([ids.moved]);
  });

  it("breaks ties as the grid does: source order, then the latest received", async () => {
    const archived = (minutes: number) => minute(kickoff, minutes);
    const bySource = await fixture(kickoff, { championship: otherChampionshipId });
    await prices(bySource, [
      { column: "draw", price: "3.05", receivedAt: archived(10), source: "odds_history" },
      { column: "draw", price: "2.15", receivedAt: archived(10), source: "primatips" },
    ]);
    const byReceipt = await fixture(kickoff, { championship: otherChampionshipId });
    await prices(byReceipt, [
      { column: "draw", price: "2.15", receivedAt: archived(20) },
      { column: "draw", price: "3.05", receivedAt: archived(5) },
    ]);

    expect(await matching("2.15", asOf, "draw")).toEqual([bySource, byReceipt].sort());
    expect(await matching("3.05", asOf, "draw")).toEqual([]);
  });

  it("does not match a price in the window before it is available", async () => {
    const id = await fixture(kickoff, { championship: otherChampionshipId });
    await prices(id, [{ column: "away", price: "2.1", receivedAt: minute(kickoff, -30) }]);

    expect(await matching("2.1", minute(kickoff, -31), "away")).toEqual([]);
    expect(await matching("2.1", minute(kickoff, -30), "away")).toEqual([]);
    expect(await matching("2.1", minute(kickoff, -29), "away")).toEqual([id]);
  });

  it("agrees with the cell on a full tie between a price in the window and one outside", async () => {
    // Same source and receipt: a full tie, which the first stored price wins in both.
    const tie = { source: "odds_history", receivedAt: minute(kickoff, 10) } as const;
    const insideFirst = await fixture(kickoff, { championship: otherChampionshipId });
    await prices(insideFirst, [
      { column: "under2_5", price: "2.1", ...tie },
      { column: "under2_5", price: "2.5", ...tie },
    ]);
    const outsideFirst = await fixture(kickoff, { championship: otherChampionshipId });
    await prices(outsideFirst, [
      { column: "under2_5", price: "2.5", ...tie },
      { column: "under2_5", price: "2.1", ...tie },
    ]);

    const { rows: cells } = await reader.list({
      asOf,
      limit: 50,
      filter: { championshipId: otherChampionshipId },
    });
    const cellOf = (id: string) => cells.find((row) => row.id === id)?.odds.under2_5;

    expect(await matching("2.1", asOf, "under2_5")).toEqual([insideFirst]);
    expect([cellOf(insideFirst), cellOf(outsideFirst)]).toEqual(["2.1000", "2.5000"]);
  });

  it("combines several columns, all of which must match", async () => {
    const id = await fixture(kickoff, { championship: otherChampionshipId });
    await prices(id, [
      { column: "home", price: "2.1", receivedAt: minute(kickoff, -120) },
      { column: "over2_5", price: "1.85", receivedAt: minute(kickoff, -120) },
    ]);

    const { rows } = await reader.list({
      asOf,
      limit: 50,
      filter: {
        championshipId: otherChampionshipId,
        prices: [
          { column: "home", window: windowOf("2.1") },
          { column: "over2_5", window: windowOf("1.85") },
        ],
      },
    });

    expect(rows.map((row) => row.id)).toEqual([id]);
  });
});

describe("pagination and filters", () => {
  const asOf = at("2026-01-01T00:00:00.000Z");
  let ids: string[];

  beforeAll(async () => {
    // Same kickoff: the first hex digit fixes which ID sorts first.
    const pinned = (digit: number) => `${digit}${randomUUID().slice(1)}`;
    ids = [
      await fixture("2025-05-03T18:00:00.000Z", { away: teamC }),
      await fixture("2025-05-02T18:00:00.000Z", { id: pinned(9) }),
      await fixture("2025-05-02T18:00:00.000Z", { id: pinned(1), home: teamC }),
      await fixture("2025-05-01T18:00:00.000Z"),
    ];
  });

  it("pages by kickoff, newest first, then by ID, without gaps or repeats", async () => {
    const seen: string[] = [];
    let cursor: GridPage["cursor"];
    for (;;) {
      const { rows, older } = await listMatchGrid(
        { reader },
        { asOf, filter: { championshipId }, cursor, limit: 2 },
      );
      seen.push(...rows.map((row) => row.id));
      const last = rows.at(-1);
      if (!older || !last) break;
      cursor = { kickoffAt: last.kickoffAt, id: last.id };
    }

    const mine = seen.filter((id) => ids.includes(id));
    expect(mine).toEqual(ids);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("reads the rows nearest before a row, in grid order, and which sides hold more", async () => {
    // Other tests may add fixtures to the championship: expect what the full list holds.
    const { rows: all } = await reader.list(page({ asOf, filter: { championshipId } }));
    const order = all.map((row) => row.id);
    const before = async (id: string | undefined, limit: number) => {
      const row = all.find((r) => r.id === id);
      if (!row) throw new Error("fixture not listed");
      return listMatchGrid(
        { reader },
        {
          asOf,
          filter: { championshipId },
          before: { kickoffAt: row.kickoffAt, id: row.id },
          limit,
        },
      );
    };

    const at = order.indexOf(ids[3] ?? "");
    const near = await before(ids[3], 2);
    expect(near.rows.map((row) => row.id)).toEqual(order.slice(at - 2, at));
    expect(near.newer).toBe(at > 2);
    expect(near.older).toBe(true);
    const top = await before(order[2], 2);
    expect(top.rows.map((row) => row.id)).toEqual(order.slice(0, 2));
    expect(top.newer).toBe(false);
  });

  it("filters by a team at home or away", async () => {
    const { rows } = await reader.list(page({ asOf, filter: { teamId: teamC } }));

    expect(rows.map((row) => row.id)).toEqual([ids[0], ids[2]]);
  });
});
