// Test tooling, not shipped (.dockerignore): seeds the web end-to-end tests' data into the test
// database before their API starts, a user with access, one championship of settled matches and
// one with enough of them, without prices, for several pages.
// The matches are replaced on every run, so a long-lived local database never serves stale ones.
// Started by apps/web/playwright.config.ts: `node e2e/seed.ts --seed '<JSON>'` with the user and
// IDs of apps/web/e2e/baza-data.ts.
import { parseArgs } from "node:util";
import { flags as flagList, matchGridColumns } from "@smart-bet/contracts";
import { createAccess, GRID_COLUMNS } from "@smart-bet/core";
import { loadAccessConfigOrExit, loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createDb } from "@smart-bet/core/platform/db";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createLogger } from "@smart-bet/core/platform/logger";
import { unconfiguredMailer } from "@smart-bet/core/platform/mail";

type Seed = {
  user: { email: string; password: string };
  championship: { id: string; name: string };
  pagingChampionship: { id: string; name: string; matches: number; firstKickoff: string };
  teams: { id: string; name: string }[];
};

const config = loadConfigOrExit();
// Never the development database: these rows would mix with real data.
if (new URL(config.databaseUrl).pathname !== "/smartbet_test") {
  console.error("e2e-seed writes only to the smartbet_test database");
  process.exit(2);
}
const { values } = parseArgs({ options: { seed: { type: "string" } } });
const seed = JSON.parse(values.seed ?? "null") as Seed | null;
if (seed === null || seed.teams.length < 4) {
  console.error("e2e-seed needs --seed with a user, a championship and four teams");
  process.exit(2);
}

// [home team, away team, kickoff, home goals, away goals, home price]. The home prices sit on
// both sides of the 2.1 odds filter's window, 2.1 up to 2.2. The last match kicks off late in the
// UTC evening, already the next day in Moscow, for the time-zone test.
const MATCHES = [
  [0, 1, "2025-03-08T18:00:00Z", 2, 1, "2.1000"],
  [2, 0, "2025-03-07T18:00:00Z", 0, 0, "2.1005"],
  [1, 2, "2025-03-06T18:00:00Z", 1, 2, "2.1009"],
  [3, 0, "2025-03-05T18:00:00Z", 3, 1, "2.1020"],
  [0, 3, "2025-03-04T18:00:00Z", 1, 1, "1.8500"],
  [1, 0, "2025-03-03T18:00:00Z", 0, 2, "2.0990"],
  [2, 3, "2025-03-02T18:00:00Z", 2, 2, "2.5000"],
  [3, 1, "2025-03-01T18:00:00Z", 1, 0, "2.1000"],
  [2, 3, "2025-03-10T22:30:00Z", 1, 0, "1.5000"],
] as const;

/** A made-up price for the other columns, fixed per match and column. */
const otherPrice = (match: number, column: number) =>
  (1.3 + ((match * 7 + column * 13) % 30) / 10).toFixed(2);

const log = createLogger({ service: "e2e-seed", level: config.logLevel });
const db = createDb(config.databaseUrl);
const access = createAccess({
  db,
  config: loadAccessConfigOrExit(),
  flags: createFlags(flagList, config.flags),
  mailer: unconfiguredMailer,
  log,
});

try {
  const { user, championship, pagingChampionship, teams } = seed;
  if ((await db.user.count({ where: { email: user.email } })) === 0)
    await access.createAccount({
      ...user,
      role: "user",
      accessUntil: new Date("2099-12-31T00:00:00Z"),
    });
  // Each run saves filters as this user; starting empty keeps it below the per-user limit.
  await db.savedFilter.deleteMany({ where: { owner: { email: user.email } } });
  const fixtureIds = MATCHES.map((_, index) => `${championship.id.slice(0, -3)}${100 + index}`);
  const pagingIds = Array.from(
    { length: pagingChampionship.matches },
    (_, index) => `e2e0b0a0-0000-4000-8001-${String(index).padStart(12, "0")}`,
  );
  await db.$transaction(async (tx) => {
    // The seed's championships are its own: a match another checkout's seed added to them goes
    // too, or the tests on them would count it.
    const stale = await tx.fixture.findMany({
      where: { championshipId: { in: [championship.id, pagingChampionship.id] } },
      select: { id: true },
    });
    const replaced = [...new Set([...fixtureIds, ...pagingIds, ...stale.map(({ id }) => id)])];
    await tx.fixtureRef.deleteMany({ where: { fixtureId: { in: replaced } } });
    await tx.oddsPrice.deleteMany({ where: { fixtureId: { in: replaced } } });
    await tx.fixtureResult.deleteMany({ where: { fixtureId: { in: replaced } } });
    await tx.fixture.deleteMany({ where: { id: { in: replaced } } });
    for (const { id, name } of [championship, pagingChampionship])
      await tx.championship.upsert({ where: { id }, create: { id, name }, update: { name } });
    for (const team of teams)
      await tx.team.upsert({ where: { id: team.id }, create: team, update: { name: team.name } });
    for (const [
      index,
      [home, away, kickoff, homeGoals, awayGoals, homePrice],
    ] of MATCHES.entries()) {
      const id = fixtureIds[index] ?? "";
      const kickoffAt = new Date(kickoff);
      const homeTeamId = teams[home]?.id ?? "";
      const awayTeamId = teams[away]?.id ?? "";
      await tx.fixture.create({
        data: { id, championshipId: championship.id, homeTeamId, awayTeamId, kickoffAt },
      });
      await tx.oddsPrice.createMany({
        data: matchGridColumns.map((column, at) => ({
          fixtureId: id,
          ...GRID_COLUMNS[column],
          price: column === "home" ? homePrice : otherPrice(index, at),
          source: "odds_history",
          sourceRecord: `e2e:${id}`,
          receivedAt: new Date(kickoffAt.getTime() - 3_600_000),
        })),
      });
      await tx.fixtureResult.create({
        data: {
          fixtureId: id,
          homeGoals,
          awayGoals,
          source: "odds_history",
          sourceRecord: `e2e:${id}`,
          receivedAt: new Date(kickoffAt.getTime() + 7_200_000),
        },
      });
    }
    const teamAt = (index: number) => {
      const team = teams[index % teams.length];
      if (!team) throw new Error("e2e-seed needs teams");
      return team.id;
    };
    // One a day, newest first, so each page's rows are told apart by their kickoff.
    const kickoffOf = (index: number) =>
      new Date(Date.parse(pagingChampionship.firstKickoff) - index * 86_400_000);
    await tx.fixture.createMany({
      data: pagingIds.map((id, index) => ({
        id,
        championshipId: pagingChampionship.id,
        homeTeamId: teamAt(index),
        awayTeamId: teamAt(index + 1),
        kickoffAt: kickoffOf(index),
      })),
    });
    await tx.fixtureResult.createMany({
      data: pagingIds.map((id, index) => ({
        fixtureId: id,
        homeGoals: index % 3,
        awayGoals: index % 2,
        source: "odds_history",
        sourceRecord: `e2e:${id}`,
        receivedAt: new Date(kickoffOf(index).getTime() + 7_200_000),
      })),
    });
  });
  log.info({ matches: MATCHES.length + pagingIds.length }, "e2e data seeded");
} catch (error) {
  log.error({ err: error }, "e2e data not seeded");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
