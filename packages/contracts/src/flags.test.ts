import { describe, expect, it } from "vitest";
import { flagEnvName } from "./flags.ts";

describe("flagEnvName", () => {
  it.each([
    ["newBacktestEngine", "FLAG_NEW_BACKTEST_ENGINE"],
    ["alerts", "FLAG_ALERTS"],
    ["aiV2", "FLAG_AI_V2"],
  ])("maps %s to %s", (name, env) => {
    expect(flagEnvName(name)).toBe(env);
  });
});
