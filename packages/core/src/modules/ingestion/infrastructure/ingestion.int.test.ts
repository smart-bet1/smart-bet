import { randomUUID } from "node:crypto";
import { PgBoss } from "pg-boss";
import { expect, it } from "vitest";
import { loadConfigOrExit } from "../../../platform/config/index.ts";
import { createDb } from "../../../platform/db/index.ts";
import { createLogger } from "../../../platform/logger/index.ts";
import type { OddsProvider } from "../application/ingest-day.ts";
import { archiveDates } from "../domain/observation.ts";
import { registerIngestionJobs } from "./jobs.ts";
import { createIngestionStore } from "./prisma-store.ts";

it("runs both queues, resumes partial archive work, and records receipt time", async () => {
  const { databaseUrl } = loadConfigOrExit();
  const log = createLogger({ service: "ingestion-test", level: "silent" });
  const boss = new PgBoss({ connectionString: databaseUrl, schedule: false });
  const db = createDb(databaseUrl);
  const store = createIngestionStore(db);
  const now = new Date("2024-12-08T10:00:00Z");
  const pendingDate = "2024-10-10";
  const otherDates = archiveDates("2024-12-08").filter((date) => date !== pendingDate);
  let archiveAttempts = 0;
  const provider: OddsProvider = {
    name: `integration-test-${randomUUID()}`,
    async *fixtures(date) {
      const isArchive = date === pendingDate;
      if (isArchive) archiveAttempts += 1;
      const isRetry = isArchive && archiveAttempts > 1;
      yield {
        fixtureDate: date,
        externalId: date,
        sourceUrl: `https://example.test/match/${date}`,
        competition: "test",
        kickoffAt: new Date(`${date}T${isRetry ? "13" : "12"}:00:00Z`),
        homeTeam: "Home",
        awayTeam: "Away",
        score: { home: 2, away: 1 },
        quotes: isRetry
          ? [{ market: "btts", line: "", selection: "no", price: "1.99" }]
          : [{ market: "btts", line: "", selection: "yes", price: "1.80" }],
      };
      if (isArchive && archiveAttempts === 1) throw new Error("provider unavailable mid-job");
    },
  };

  await boss.start();
  try {
    const registeredStore = { ...store, completedArchiveDays: async () => otherDates };
    await registerIngestionJobs(boss, log, provider, registeredStore, {
      now: () => now,
      enabled: async () => true,
    });
    expect(await boss.getSchedule("odds-refresh-calendar")).toMatchObject({ cron: "0 * * * *" });
    await expect
      .poll(
        async () => {
          const failures = await boss.findJobs("odds-ingest-day", {
            key: `${provider.name}:archive:${pendingDate}`,
          });
          return failures.filter((job) => job.state === "retry").length;
        },
        { timeout: 12_000 },
      )
      .toBe(1);
    const pending = await boss.findJobs("odds-ingest-day", {
      key: `${provider.name}:archive:${pendingDate}`,
    });
    const retry = pending.find((job) => job.state === "retry");
    if (!retry) throw new Error("retry expected");
    await boss.update("odds-ingest-day", undefined, {
      id: retry.id,
      startAfter: new Date().toISOString(),
    });
    await expect
      .poll(() => store.archiveDayComplete(provider.name, pendingDate), { timeout: 8_000 })
      .toBe(true);
    expect(archiveAttempts).toBe(2);
    const saved = await db.ingestedFixture.findUniqueOrThrow({
      where: { provider_externalId: { provider: provider.name, externalId: pendingDate } },
      include: { captures: { include: { odds: true } } },
    });
    expect(saved.captures).toHaveLength(1);
    const [capture] = saved.captures;
    expect(capture).toMatchObject({
      homeGoals: 2,
      awayGoals: 1,
      kickoffAt: new Date(`${pendingDate}T12:00:00Z`),
      odds: [{ selection: "yes" }],
    });
    expect(capture?.receivedAt.getTime()).toBeGreaterThan(
      new Date(`${pendingDate}T12:00:00Z`).getTime(),
    );
    expect(
      await db.ingestedFixtureCapture.count({
        where: { captureKind: "refresh", fixture: { provider: provider.name } },
      }),
    ).toBe(3);
  } finally {
    await boss.stop();
    await db.$disconnect();
  }
}, 30_000);
