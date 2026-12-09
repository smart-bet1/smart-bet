import { describe, expect, it } from "vitest";
import { captureLogs } from "../../../platform/logger/index.ts";
import {
  type CaptureBatch,
  type CaptureRecords,
  type CollectedCapture,
  importCollectedOdds,
  toRecords,
} from "./import-collected-odds.ts";

const kickoff = new Date("2025-01-04T15:00:00Z");

const capture = (captureId: bigint, receivedAt: Date): CollectedCapture => ({
  captureId,
  sourceRecord: `test:${captureId}`,
  source: "primatips",
  bookmaker: null,
  sourceUrl: "https://example.com/tip/1",
  receivedAt,
  kickoffAt: kickoff,
  fixture: {
    refs: [{ source: "primatips", externalId: "1" }],
    nameSource: "primatips",
    championship: "league",
    homeTeam: "Home",
    awayTeam: "Away",
    kickoffAt: kickoff,
  },
  prices: [{ market: "1x2", line: "", outcome: "home", price: "2.1000" }],
  result: { homeGoals: 1, awayGoals: 0 },
});

describe("toRecords", () => {
  it("keeps each record's source, page and receipt time, and leaves availableAt to the database", () => {
    const records = toRecords(capture(1n, new Date("2026-12-01T10:00:00Z")));
    expect(records.prices[0]).toEqual({
      market: "1x2",
      line: "",
      outcome: "home",
      price: "2.1000",
      source: "primatips",
      bookmaker: null,
      sourceRecord: "test:1",
      sourceUrl: "https://example.com/tip/1",
      receivedAt: new Date("2026-12-01T10:00:00Z"),
    });
    expect(records.result).toEqual({
      homeGoals: 1,
      awayGoals: 0,
      source: "primatips",
      sourceRecord: "test:1",
      sourceUrl: "https://example.com/tip/1",
      receivedAt: new Date("2026-12-01T10:00:00Z"),
    });
  });
});

describe("importCollectedOdds", () => {
  it("resumes after the stored cursor, passes rejected captures and logs every refusal", async () => {
    const batches: Record<string, CaptureBatch> = {
      "7": {
        captures: [capture(6n, kickoff), capture(8n, kickoff)],
        rejected: [{ captureId: 9n, reason: "no kickoff" }],
        lastCaptureId: 9n,
      },
      "9": { captures: [], rejected: [], lastCaptureId: null },
    };
    const reads: bigint[] = [];
    const saved: CaptureRecords[][] = [];
    const { log, records } = captureLogs("worker");

    const summary = await importCollectedOdds({
      source: {
        read: async (after) => {
          reads.push(after);
          return batches[String(after)] as CaptureBatch;
        },
      },
      store: {
        lastImportedCaptureId: async () => 7n,
        save: async (batch) => {
          saved.push(batch);
          return {
            fixtures: 1,
            prices: 1,
            results: 1,
            rejected: [{ captureId: 6n, reason: "kickoff move refused" }],
          };
        },
      },
      now: () => kickoff,
      log,
    });

    expect(reads).toEqual([7n, 9n]);
    expect(saved).toHaveLength(1);
    // The store's refusals count and log like the reader's.
    expect(summary).toEqual({ captures: 1, rejected: 2, fixtures: 1, prices: 1, results: 1 });
    expect(records()).toContainEqual(
      expect.objectContaining({ captureId: "9", reason: "no kickoff" }),
    );
    expect(records()).toContainEqual(
      expect.objectContaining({ captureId: "6", reason: "kickoff move refused" }),
    );
  });
});
