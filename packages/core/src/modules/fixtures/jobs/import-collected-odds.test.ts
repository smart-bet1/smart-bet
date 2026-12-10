import { flags as flagList } from "@smart-bet/contracts";
import { describe, expect, it, vi } from "vitest";
import { createFlags } from "../../../platform/flags/index.ts";
import { captureLogs } from "../../../platform/logger/index.ts";
import {
  collectedOddsImportHandler,
  importCollectedOddsJob,
  scheduleCollectedOddsImport,
} from "./import-collected-odds.ts";

const summary = {
  captures: 1,
  rejected: 0,
  fixtures: 1,
  prices: 3,
  results: 1,
  championships: 0,
  teams: 0,
};

describe("collected odds import job", () => {
  it("does nothing while the flag is off", async () => {
    const run = vi.fn(async () => summary);
    const { log } = captureLogs("worker", "silent");
    const handler = collectedOddsImportHandler({ flags: createFlags(flagList, {}), run });
    await handler({}, { log, jobId: "1" });
    expect(run).not.toHaveBeenCalled();
  });

  it("runs the import while the flag is on", async () => {
    const run = vi.fn(async () => summary);
    const { log, records } = captureLogs("worker");
    const flags = createFlags(flagList, { importCollectedOdds: true });
    await collectedOddsImportHandler({ flags, run })({}, { log, jobId: "1" });
    expect(run).toHaveBeenCalledOnce();
    expect(records()).toContainEqual(expect.objectContaining({ prices: 3 }));
  });

  it("is scheduled hourly at minute 10 UTC, one at a time", async () => {
    const boss = { createQueue: vi.fn(async () => {}), schedule: vi.fn(async () => {}) };
    await scheduleCollectedOddsImport(boss);
    expect(boss.createQueue).toHaveBeenCalledWith(importCollectedOddsJob.name, {
      policy: "exclusive",
    });
    expect(boss.schedule).toHaveBeenCalledWith(
      importCollectedOddsJob.name,
      "10 * * * *",
      { payload: {} },
      { tz: "UTC", missed: "once" },
    );
  });
});
