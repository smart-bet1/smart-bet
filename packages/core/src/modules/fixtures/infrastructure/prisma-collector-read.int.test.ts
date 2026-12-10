import { randomUUID } from "node:crypto";
import { flags as flagList } from "@smart-bet/contracts";
import { afterAll, beforeAll, expect, it } from "vitest";
import { loadConfigOrExit } from "../../../platform/config/index.ts";
import { createDb } from "../../../platform/db/index.ts";
import { createFlags } from "../../../platform/flags/index.ts";
import { oddsFilterWindow } from "../domain/match-grid.ts";
import { createMatchGrid } from "../index.ts";
import { createPrismaDataHealth } from "./prisma-data-health.ts";
import { createPrismaFixtureRecords } from "./prisma-fixture-records.ts";
import { createPrismaMatchGrid } from "./prisma-match-grid.ts";

const db = createDb(loadConfigOrExit().databaseUrl);
const championshipId = randomUUID();
const fixtureId = randomUUID();
const [homeTeamId, awayTeamId] = [randomUUID(), randomUUID()];
const kickoffAt = new Date("2025-03-01T18:00:00Z");
const receivedAt = new Date("2025-03-02T00:00:00Z");
const asOf = new Date("2025-03-02T01:00:00Z");
const resultAvailableAt = new Date("2025-03-01T21:00:00Z");
const rank = "CASE source WHEN 'primatips' THEN 0 WHEN 'odds_history' THEN 1 END";

beforeAll(async () => {
  await db.championship.create({ data: { id: championshipId, name: "Contract League" } });
  await db.team.createMany({
    data: [
      { id: homeTeamId, name: "Contract Home" },
      { id: awayTeamId, name: "Contract Away" },
    ],
  });
  await db.fixture.create({
    data: { id: fixtureId, championshipId, homeTeamId, awayTeamId, kickoffAt },
  });
  await db.oddsPrice.createMany({
    data: ["primatips", "odds_history"].map((source) => ({
      fixtureId,
      source,
      sourceRecord: randomUUID(),
      receivedAt,
      market: "1x2",
      line: "",
      outcome: "home",
      price: source === "primatips" ? "2.0500" : "1.7000",
    })),
  });
  await db.fixtureResult.create({
    data: {
      fixtureId,
      source: "primatips",
      sourceRecord: randomUUID(),
      receivedAt,
      homeGoals: 2,
      awayGoals: 1,
    },
  });

  await db.fixtureResult.create({
    data: {
      fixtureId,
      source: "odds_history",
      sourceRecord: randomUUID(),
      receivedAt,
      homeGoals: 1,
      awayGoals: 0,
    },
  });
  await db.$executeRaw`CREATE SCHEMA odds_read_v1`;
  await db.$executeRaw`CREATE VIEW odds_read_v1.fixture AS SELECT * FROM public.fixture`;
  await db.$executeRaw`CREATE VIEW odds_read_v1.championship AS SELECT * FROM public.championship`;
  await db.$executeRaw`CREATE VIEW odds_read_v1.team AS SELECT * FROM public.team`;
  await db.$executeRaw`CREATE VIEW odds_read_v1.collected_capture_import AS SELECT * FROM public.collected_capture_import`;
  await db.$executeRawUnsafe(`CREATE VIEW odds_read_v1.odds_price AS
    SELECT p.*, ${rank} AS source_priority FROM public.odds_price p`);
  await db.$executeRawUnsafe(`CREATE VIEW odds_read_v1.fixture_result AS
    SELECT r.*, ${rank} AS source_priority FROM public.fixture_result r`);
});

afterAll(async () => {
  await db.$executeRaw`DROP SCHEMA IF EXISTS odds_read_v1 CASCADE`;
  await db.oddsPrice.deleteMany({ where: { fixtureId } });
  await db.fixtureResult.deleteMany({ where: { fixtureId } });
  await db.fixture.deleteMany({ where: { id: fixtureId } });
  await db.team.deleteMany({ where: { id: { in: [homeTeamId, awayTeamId] } } });
  await db.championship.deleteMany({ where: { id: championshipId } });
  await db.$disconnect();
});

const window = oddsFilterWindow("2.05");
if (!window) throw new Error("invalid test odds");

const page = {
  limit: 10,
  asOf,
  filter: {
    championshipId,
    teamId: homeTeamId,
    side: "home" as const,
    settledOnly: true,
    prices: [{ column: "home" as const, window }],
  },
};

it("preserves grid, saved filter identifiers and kickoff visibility across both readers", async () => {
  const legacyGrid = createPrismaMatchGrid(db);
  const contractGrid = createPrismaMatchGrid(db, true);
  expect(await contractGrid.list(page)).toEqual(await legacyGrid.list(page));
  expect(await contractGrid.count(page)).toBe(1);
  expect(await contractGrid.listAll(page)).toEqual(await legacyGrid.listAll(page));

  const legacy = createPrismaFixtureRecords(db);
  const contract = createPrismaFixtureRecords(db, true);
  const bet = { betOn: { fixtureId } };
  expect(await contract.shownPrices([fixtureId], { asOf: kickoffAt })).toEqual([]);
  expect(await contract.shownPrices([fixtureId], bet)).toEqual(
    await legacy.shownPrices([fixtureId], bet),
  );
  expect(await contract.shownResults([fixtureId], { asOf: resultAvailableAt })).toEqual([]);
  expect(await contract.shownResults([fixtureId], { asOf })).toMatchObject([
    { homeGoals: 2, awayGoals: 1 },
  ]);
  expect(await contract.shownResults([fixtureId], { asOf })).toEqual(
    await legacy.shownResults([fixtureId], { asOf }),
  );
});

it("uses the contract rank for display and filters, even for a newly published source", async () => {
  await db.$executeRawUnsafe(`CREATE OR REPLACE VIEW odds_read_v1.odds_price AS
    SELECT p.id, p.fixture_id, p.market, p.line, p.outcome, p.price,
      CASE WHEN p.source = 'odds_history' THEN 'new_published_source' ELSE p.source END AS source,
      p.bookmaker, p.source_record, p.source_url, p.received_at, p.available_at, p.imported_at,
      CASE WHEN p.source = 'odds_history' THEN -1 ELSE 0 END AS source_priority
    FROM public.odds_price p`);
  try {
    const contract = createPrismaMatchGrid(db, true);
    expect(await contract.count(page)).toBe(0);
    const rows = await contract.list({ ...page, filter: { championshipId } });
    expect(rows[0]?.odds.home).toBe("1.7000");
    const chosen = await createPrismaFixtureRecords(db, true).shownPrices([fixtureId], { asOf });
    expect(chosen[0]?.source).toBe("new_published_source");
    const matchGrid = (enabled: boolean) =>
      createMatchGrid({
        db,
        flags: createFlags(flagList, { collectorReadContract: enabled }),
        requirePermission: () => async (_context, next) => next(),
        requireEntitlement: () => async (_context, next) => next(),
        smallSampleThreshold: 10,
        now: () => asOf,
      });
    const selection = {
      asOf,
      markets: ["home"] as const,
      odds: { home: "2.05" },
      filter: { championshipId },
    };
    expect(await matchGrid(false).countTwins(selection)).toBe(1);
    expect(await matchGrid(true).countTwins(selection)).toBe(0);
  } finally {
    await db.$executeRawUnsafe(`CREATE OR REPLACE VIEW odds_read_v1.odds_price AS
      SELECT p.*, ${rank} AS source_priority FROM public.odds_price p`);
  }
});

it("reads data health from the contract", async () => {
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`CREATE OR REPLACE VIEW odds_read_v1.fixture AS
      SELECT * FROM public.fixture WHERE false`;
    await tx.$executeRaw`CREATE OR REPLACE VIEW odds_read_v1.collected_capture_import AS
      SELECT 99999::bigint AS capture_id, 'imported'::text AS outcome, NULL::text AS reason,
             false AS retryable, CAST('2025-03-02T00:00Z' AS TIMESTAMPTZ(3)) AS imported_at,
             NULL::jsonb AS issues`;
    const day = { from: kickoffAt, until: asOf };
    expect((await createPrismaDataHealth(tx, true).counts(day)).fixtures).toBe(0);
    expect((await createPrismaDataHealth(tx).counts(day)).fixtures).toBeGreaterThan(0);
    expect((await createPrismaDataHealth(tx, true).importLog(day, 5)).newestImportAt).toEqual(
      receivedAt,
    );
    await tx.$executeRaw`CREATE OR REPLACE VIEW odds_read_v1.fixture AS SELECT * FROM public.fixture`;
    await tx.$executeRaw`CREATE OR REPLACE VIEW odds_read_v1.collected_capture_import AS
      SELECT * FROM public.collected_capture_import`;
  });
});
