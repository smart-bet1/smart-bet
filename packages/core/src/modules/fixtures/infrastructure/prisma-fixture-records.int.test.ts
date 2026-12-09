import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfigOrExit } from "../../../platform/config/index.ts";
import { createDb } from "../../../platform/db/index.ts";
import { priceAvailableAt, resultAvailableAt } from "../domain/availability.ts";
import { createPrismaFixtureRecords } from "./prisma-fixture-records.ts";

// The visibility rules of docs/adr/011-odds-collector-ingestion.md against PostgreSQL. Records
// are written as the import writes them: availableAt from domain/availability.ts.

const db = createDb(loadConfigOrExit().databaseUrl);
const records = createPrismaFixtureRecords(db);

const KICKOFF = new Date("2026-05-01T18:00:00Z");
const ARCHIVE_LOADED = new Date("2026-12-10T09:00:00Z");
const ms = (offset: number, from = KICKOFF) => new Date(from.getTime() + offset);
const HOUR = 60 * 60 * 1000;

// Each run makes its own rows, so it shares the test database with other suites safely.
const fixtureIds: string[] = [];
let championshipId: string;
let teamIds: [string, string];

beforeAll(async () => {
  championshipId = (await db.championship.create({ data: { name: "Test league" } })).id;
  const home = await db.team.create({ data: { name: "Home FC" } });
  const away = await db.team.create({ data: { name: "Away FC" } });
  teamIds = [home.id, away.id];
});

afterAll(async () => {
  const mine = { fixtureId: { in: fixtureIds } };
  await db.oddsPrice.deleteMany({ where: mine });
  await db.fixtureResult.deleteMany({ where: mine });
  await db.fixture.deleteMany({ where: { id: { in: fixtureIds } } });
  await db.team.deleteMany({ where: { id: { in: teamIds } } });
  await db.championship.delete({ where: { id: championshipId } });
  await db.$disconnect();
});

async function fixture(kickoffAt: Date): Promise<{ id: string; kickoffAt: Date }> {
  const { id } = await db.fixture.create({
    data: { championshipId, homeTeamId: teamIds[0], awayTeamId: teamIds[1], kickoffAt },
  });
  fixtureIds.push(id);
  return { id, kickoffAt };
}

type PriceInput = {
  outcome?: string;
  price?: string;
  source?: "primatips" | "odds_history";
  receivedAt: Date;
};

async function price(of: { id: string; kickoffAt: Date }, input: PriceInput) {
  await db.oddsPrice.create({
    data: {
      fixtureId: of.id,
      market: "1x2",
      line: "",
      outcome: input.outcome ?? "home",
      price: input.price ?? "2.1000",
      source: input.source ?? "primatips",
      sourceRecord: `test:${randomUUID()}`,
      receivedAt: input.receivedAt,
      availableAt: priceAvailableAt(input.receivedAt, of.kickoffAt),
    },
  });
}

async function result(of: { id: string; kickoffAt: Date }, receivedAt: Date, score = [2, 1]) {
  await db.fixtureResult.create({
    data: {
      fixtureId: of.id,
      homeGoals: score[0] ?? 0,
      awayGoals: score[1] ?? 0,
      source: "primatips",
      sourceRecord: `test:${randomUUID()}`,
      receivedAt,
      availableAt: resultAvailableAt(receivedAt, of.kickoffAt),
    },
  });
}

const shownPrices = async (ids: string[], visibility: Parameters<typeof records.shownPrices>[1]) =>
  (await records.shownPrices(ids, visibility)).map((p) => p.price.toFixed(4));

describe("an archived price, received after kickoff", () => {
  it("is invisible before kickoff, to its own bet at kickoff, to others after kickoff", async () => {
    const match = await fixture(KICKOFF);
    await price(match, { receivedAt: ARCHIVE_LOADED, price: "1.8500" });
    const sameTime = await fixture(KICKOFF);
    const later = await fixture(ms(HOUR));

    expect(await shownPrices([match.id], { asOf: ms(-1) })).toEqual([]);
    expect(await shownPrices([match.id], { asOf: KICKOFF })).toEqual([]);
    expect(await shownPrices([match.id], { asOf: ms(1) })).toEqual(["1.8500"]);

    expect(await shownPrices([match.id], { betOn: { fixtureId: match.id } })).toEqual(["1.8500"]);
    expect(await shownPrices([match.id], { betOn: { fixtureId: sameTime.id } })).toEqual([]);
    expect(await shownPrices([match.id], { betOn: { fixtureId: later.id } })).toEqual(["1.8500"]);
  });
});

describe("a price received before kickoff", () => {
  it("is visible from its receivedAt", async () => {
    const match = await fixture(KICKOFF);
    const receivedAt = ms(-2 * HOUR);
    await price(match, { receivedAt, price: "2.0500" });
    const bettingEarlier = await fixture(receivedAt);
    const bettingLater = await fixture(ms(-HOUR));

    expect(await shownPrices([match.id], { asOf: receivedAt })).toEqual([]);
    expect(await shownPrices([match.id], { asOf: ms(1, receivedAt) })).toEqual(["2.0500"]);
    expect(await shownPrices([match.id], { betOn: { fixtureId: bettingEarlier.id } })).toEqual([]);
    expect(await shownPrices([match.id], { betOn: { fixtureId: bettingLater.id } })).toEqual([
      "2.0500",
    ]);
  });
});

describe("an archived result", () => {
  it("is invisible until kickoff + 3 h and visible after", async () => {
    const match = await fixture(KICKOFF);
    await result(match, ARCHIVE_LOADED);
    const knownAt = ms(3 * HOUR);

    expect(await records.shownResults([match.id], { asOf: knownAt })).toEqual([]);
    expect(await records.shownResults([match.id], { betOn: { fixtureId: match.id } })).toEqual([]);
    expect(await records.shownResults([match.id], { asOf: ms(1, knownAt) })).toEqual([
      {
        fixtureId: match.id,
        homeGoals: 2,
        awayGoals: 1,
        source: "primatips",
        receivedAt: ARCHIVE_LOADED,
        availableAt: knownAt,
      },
    ]);
  });

  it("received within 3 h of kickoff, is visible from its receivedAt", async () => {
    const match = await fixture(KICKOFF);
    const receivedAt = ms(110 * 60 * 1000);
    await result(match, receivedAt);

    expect(await records.shownResults([match.id], { asOf: receivedAt })).toEqual([]);
    expect(await records.shownResults([match.id], { asOf: ms(1, receivedAt) })).toHaveLength(1);
  });
});

describe("a result in a backtest", () => {
  it("is hidden from its own bet even when known exactly at kickoff", async () => {
    const match = await fixture(KICKOFF);
    await result(match, KICKOFF);

    expect(await records.shownResults([match.id], { betOn: { fixtureId: match.id } })).toEqual([]);
  });

  it("of another fixture is hidden at the bet's kickoff and visible to a bet 1 ms later", async () => {
    const match = await fixture(KICKOFF);
    const knownAt = ms(HOUR);
    await result(match, knownAt);
    const atSameTime = await fixture(knownAt);
    const justAfter = await fixture(ms(1, knownAt));

    expect(await records.shownResults([match.id], { betOn: { fixtureId: atSameTime.id } })).toEqual(
      [],
    );
    expect(
      await records.shownResults([match.id], { betOn: { fixtureId: justAfter.id } }),
    ).toHaveLength(1);
  });

  it("refuses a bet on a fixture that does not exist", async () => {
    await expect(records.shownResults([], { betOn: { fixtureId: randomUUID() } })).rejects.toThrow(
      /does not exist/,
    );
  });
});

describe("moving a kickoff", () => {
  it("recomputes availableAt of the fixture's prices and results from the new kickoff", async () => {
    const k1 = KICKOFF;
    const k2 = ms(4 * HOUR);
    const receivedAt = ms(2 * HOUR); // between the two kickoffs
    const match = await fixture(k1);
    await price(match, { receivedAt, price: "1.7000" });
    await result(match, ARCHIVE_LOADED);

    expect(await shownPrices([match.id], { asOf: ms(1, k1) })).toEqual(["1.7000"]);

    await records.moveKickoff(match.id, k2);

    expect((await db.fixture.findUniqueOrThrow({ where: { id: match.id } })).kickoffAt).toEqual(k2);
    expect(await shownPrices([match.id], { asOf: receivedAt })).toEqual([]);
    expect(await shownPrices([match.id], { asOf: ms(1, receivedAt) })).toEqual(["1.7000"]);
    const [shown] = await records.shownResults([match.id], { asOf: ARCHIVE_LOADED });
    expect(shown?.availableAt).toEqual(ms(3 * HOUR, k2));
  });

  it("refuses, changing nothing, when a result would precede the new kickoff", async () => {
    const match = await fixture(KICKOFF);
    await result(match, ms(2 * HOUR));

    await expect(records.moveKickoff(match.id, ms(3 * HOUR))).rejects.toThrow(/before/);
    expect((await db.fixture.findUniqueOrThrow({ where: { id: match.id } })).kickoffAt).toEqual(
      KICKOFF,
    );
  });
});

describe("the result a match shows", () => {
  it("is a correction received later, once it is visible", async () => {
    const match = await fixture(KICKOFF);
    const reportedAt = ms(2 * HOUR);
    const correctedAt = ms(150 * 60 * 1000);
    await result(match, reportedAt, [2, 1]);
    await result(match, correctedAt, [2, 2]);
    const score = async (asOf: Date) =>
      (await records.shownResults([match.id], { asOf })).map((r) => [r.homeGoals, r.awayGoals]);

    expect(await score(ms(1, reportedAt))).toEqual([[2, 1]]);
    expect(await score(ms(1, correctedAt))).toEqual([[2, 2]]);
  });
});

describe("the price a match shows", () => {
  const asOf = ms(HOUR);

  it("is the one with the latest availableAt", async () => {
    const match = await fixture(KICKOFF);
    await price(match, { receivedAt: ms(-3 * HOUR), price: "2.3000", source: "odds_history" });
    await price(match, { receivedAt: ms(-HOUR), price: "2.2000", source: "odds_history" });
    // PrimaTips ranks first in the source order, but its price is older.
    await price(match, { receivedAt: ms(-5 * HOUR), price: "2.4000" });

    expect(await shownPrices([match.id], { asOf: ms(-30 * 60 * 1000) })).toEqual(["2.2000"]);
  });

  it("on a tie of availableAt, is PrimaTips' over Odds History's", async () => {
    const match = await fixture(KICKOFF);
    await price(match, { receivedAt: ms(48 * HOUR), price: "1.9000", source: "odds_history" });
    await price(match, { receivedAt: ARCHIVE_LOADED, price: "1.9500", source: "odds_history" });
    await price(match, { receivedAt: ms(24 * HOUR), price: "1.9900", source: "primatips" });

    expect(await shownPrices([match.id], { asOf })).toEqual(["1.9900"]);
  });

  it("on a tie of availableAt and source, is the latest received", async () => {
    const match = await fixture(KICKOFF);
    await price(match, { receivedAt: ms(24 * HOUR), price: "3.1000" });
    await price(match, { receivedAt: ARCHIVE_LOADED, price: "3.2000" });
    await price(match, { receivedAt: ms(48 * HOUR), price: "3.3000" });

    expect(await shownPrices([match.id], { asOf })).toEqual(["3.2000"]);
  });

  it("is chosen per outcome, with the exact stored price", async () => {
    const match = await fixture(KICKOFF);
    await price(match, { outcome: "home", receivedAt: ARCHIVE_LOADED, price: "2.1234" });
    await price(match, { outcome: "away", receivedAt: ARCHIVE_LOADED, price: "3.4000" });

    const shown = await records.shownPrices([match.id], { asOf });

    expect(shown.map((p) => [p.outcome, p.price.toFixed(4), p.bookmaker])).toEqual([
      ["home", "2.1234", null],
      ["away", "3.4000", null],
    ]);
  });
});
