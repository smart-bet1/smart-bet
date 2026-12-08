import type { CaptureKind, FixtureObservation } from "../domain/observation.ts";

export type OddsProvider = {
  name: string;
  fixtures: (date: string, signal: AbortSignal) => AsyncIterable<FixtureObservation>;
};

export type IngestionStore = {
  completedArchiveDays: (provider: string, start: string, end: string) => Promise<string[]>;
  archiveDayComplete: (provider: string, date: string) => Promise<boolean>;
  save: (
    provider: string,
    fixture: FixtureObservation,
    capture: { kind: CaptureKind; key: string },
  ) => Promise<number>;
  completeArchiveDay: (provider: string, date: string, fixtures: number) => Promise<void>;
};

export async function ingestDay(
  provider: OddsProvider,
  store: IngestionStore,
  date: string,
  kind: CaptureKind,
  jobId: string,
  signal: AbortSignal,
): Promise<{ fixtures: number; prices: number; missingPrices: number; skipped: boolean }> {
  const counts = { fixtures: 0, prices: 0, missingPrices: 0, skipped: false };
  if (kind === "archive" && (await store.archiveDayComplete(provider.name, date))) {
    return { ...counts, skipped: true };
  }
  const key = kind === "archive" ? `archive:${date}` : `refresh:${jobId}`;
  for await (const fixture of provider.fixtures(date, signal)) {
    signal.throwIfAborted();
    counts.fixtures += 1;
    if (fixture.quotes.length === 0) counts.missingPrices += 1;
    counts.prices += await store.save(provider.name, fixture, { kind, key });
  }
  signal.throwIfAborted();
  if (kind === "archive") await store.completeArchiveDay(provider.name, date, counts.fixtures);
  return counts;
}
