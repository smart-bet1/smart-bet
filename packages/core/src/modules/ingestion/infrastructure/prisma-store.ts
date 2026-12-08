import type { Db } from "../../../platform/db/index.ts";
import type { IngestionStore } from "../application/ingest-day.ts";
import { day } from "../domain/observation.ts";

const dateValue = (date: string) => new Date(`${date}T00:00:00Z`);

export function createIngestionStore(db: Db): IngestionStore {
  return {
    async completedArchiveDays(provider, start, end) {
      const rows = await db.ingestedArchiveDay.findMany({
        select: { fixtureDate: true },
        where: { provider, fixtureDate: { gte: dateValue(start), lt: dateValue(end) } },
      });
      return rows.map(({ fixtureDate }) => day(fixtureDate));
    },
    async archiveDayComplete(provider, date) {
      return (
        (await db.ingestedArchiveDay.count({
          where: { provider, fixtureDate: dateValue(date) },
        })) > 0
      );
    },
    async completeArchiveDay(provider, date, fixtures) {
      const primary = { provider, fixtureDate: dateValue(date) };
      await db.ingestedArchiveDay.upsert({
        where: { provider_fixtureDate: primary },
        create: { ...primary, fixtures },
        update: {},
      });
    },
    async save(provider, fixture, capture) {
      return db.$transaction(async (transaction) => {
        const source = { provider, externalId: fixture.externalId };
        const { id: fixtureId } = await transaction.ingestedFixture.upsert({
          where: { provider_externalId: source },
          create: source,
          update: { externalId: source.externalId },
          select: { id: true },
        });
        const [savedCapture] = await transaction.ingestedFixtureCapture.createManyAndReturn({
          data: {
            fixtureId,
            sourceUrl: fixture.sourceUrl,
            competition: fixture.competition,
            bookmaker: fixture.bookmaker ?? null,
            quotePhase: fixture.quotePhase ?? null,
            fixtureDate: dateValue(fixture.fixtureDate),
            kickoffAt: fixture.kickoffAt,
            homeTeam: fixture.homeTeam,
            awayTeam: fixture.awayTeam,
            homeGoals: fixture.score?.home ?? null,
            awayGoals: fixture.score?.away ?? null,
            captureKind: capture.kind,
            captureKey: capture.key,
          },
          select: { id: true },
          skipDuplicates: true,
        });
        if (!savedCapture || fixture.quotes.length === 0) return 0;
        const { count } = await transaction.ingestedOdds.createMany({
          data: fixture.quotes.map((quote) => ({ ...quote, captureId: savedCapture.id })),
        });
        return count;
      });
    },
  };
}
