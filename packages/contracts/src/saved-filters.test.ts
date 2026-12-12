import { describe, expect, it } from "vitest";
import { savedFilterStateSchema } from "./saved-filters.ts";

describe("a saved filter's state", () => {
  const state = (filters: Record<string, string>) =>
    savedFilterStateSchema.safeParse({ version: 1, filters });

  it("keeps a rolling period by its name", () => {
    for (const period of ["7d", "30d", "3m", "ytd"])
      expect(state({ period, home: "2,1" }).data?.filters).toEqual({ period, home: "2,1" });
  });

  it("refuses a period it does not know", () => {
    expect(state({ period: "1y" }).success).toBe(false);
  });

  it("refuses a period together with a kickoff range: one replaces the other", () => {
    for (const range of [{ from: "2025-03-01" }, { to: "2025-03-01" }]) {
      const parsed = state({ period: "7d", ...range });
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues.map((issue) => issue.path)).toEqual([["filters", "period"]]);
    }
  });

  it("still reads a state with a kickoff range and no period", () => {
    expect(state({ from: "2025-03-01", to: "2025-03-08" }).data?.filters).toEqual({
      from: "2025-03-01T00:00:00.000Z",
      to: "2025-03-08T00:00:00.000Z",
    });
  });
});
