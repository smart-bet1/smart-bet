import { describe, expect, it } from "vitest";
import { captureLogs } from "../../../platform/logger/index.ts";
import {
  type CaptureBatch,
  type CaptureRecords,
  type CollectedCapture,
  importCollectedOdds,
  type RejectedCapture,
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
    const imported = {
      source: "primatips",
      sourceRecord: "test:1",
      sourceUrl: "https://example.com/tip/1",
      receivedAt: new Date("2026-12-01T10:00:00Z"),
    };
    expect(records.captureId).toBe(1n);
    expect(records.prices).toEqual([
      { market: "1x2", line: "", outcome: "home", price: "2.1000", bookmaker: null, ...imported },
    ]);
    expect(records.result).toEqual({ homeGoals: 1, awayGoals: 0, ...imported });
  });
});

describe("importCollectedOdds", () => {
  it("reads every unhandled capture, saves each batch with its rejections and logs them", async () => {
    const readerRejection: RejectedCapture = {
      captureId: 9n,
      reason: "no kickoff",
      retryable: true,
    };
    const batches: Record<string, CaptureBatch> = {
      "0": {
        captures: [capture(6n, kickoff), capture(8n, kickoff)],
        rejected: [readerRejection, { captureId: 7n, reason: "no kickoff", retryable: false }],
        dropped: [{ captureId: 8n, reason: "unknown market", issues: { market: "corners" } }],
        lastCaptureId: 9n,
      },
      "9": { captures: [], rejected: [], dropped: [], lastCaptureId: null },
    };
    const reads: bigint[] = [];
    const saved: [CaptureRecords[], RejectedCapture[]][] = [];
    const { log, records } = captureLogs("worker");

    const summary = await importCollectedOdds({
      source: {
        read: async (after) => {
          reads.push(after);
          return batches[String(after)] as CaptureBatch;
        },
      },
      store: {
        save: async (batch, rejected) => {
          saved.push([batch, rejected]);
          return {
            fixtures: 1,
            prices: 1,
            results: 1,
            rejected: [
              { captureId: 6n, reason: "kickoff move refused", retryable: true, level: "error" },
              { captureId: 10n, reason: "kickoff move refused", retryable: true, level: "error" },
            ],
            created: { championships: ["league"], teams: ["Home", "Away"] },
          };
        },
      },
      now: () => kickoff,
      log,
    });

    expect(reads).toEqual([0n, 9n]);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.[1]).toContainEqual(readerRejection);
    expect(summary).toEqual({
      captures: 0,
      rejected: 4,
      fixtures: 1,
      prices: 1,
      results: 1,
      championships: 1,
      teams: 2,
    });
    const lines = records();
    // A final rejection gets its own line; retryable ones, which recur every run, one per reason.
    expect(lines).toContainEqual(
      expect.objectContaining({ level: "warn", captureId: "7", reason: "no kickoff" }),
    );
    expect(lines).toContainEqual(
      expect.objectContaining({
        level: "error",
        msg: "collected captures held back",
        reason: "kickoff move refused",
        count: 2,
        sampleCaptureIds: ["6", "10"],
      }),
    );
    expect(lines).toContainEqual(
      expect.objectContaining({ level: "warn", reason: "no kickoff", count: 1 }),
    );
    expect(lines.filter((line) => line.captureId === "6")).toEqual([]);
    expect(lines).toContainEqual(
      expect.objectContaining({ name: "league", msg: "championship created" }),
    );
    expect(lines.filter((line) => line.msg === "team created")).toHaveLength(2);
    expect(lines).toContainEqual(
      expect.objectContaining({
        level: "warn",
        captureId: "8",
        reason: "unknown market",
        msg: "collected price dropped",
      }),
    );
  });
});
