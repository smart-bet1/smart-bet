import { flags as flagList } from "@smart-bet/contracts";
import { expect, it } from "vitest";
import { createFlags } from "../../platform/flags/index.ts";
import { createLogger } from "../../platform/logger/index.ts";
import { createBetaOverview } from "./index.ts";

it("returns the exact source values through the admin route", async () => {
  const newestImportAt = new Date("2026-12-07T11:00:00Z");
  const { routes } = createBetaOverview({
    flags: createFlags(flagList, { betaOverview: true, accounts: true }),
    log: createLogger({ service: "test", level: "silent" }),
    requirePermission: () => async (_context, next) => next(),
    now: () => new Date("2026-12-07T12:00:00Z"),
    sources: {
      freshness: async () => ({ newestImportAt, stale: false }),
      signedIn: async () => 3,
      appliedFilters: async () => 6,
      pendingInvites: async () => 4,
      newFeedback: async () => 5,
    },
  });

  const response = await routes.request("/api/admin/beta-overview");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    freshness: {
      status: "available",
      value: { newestImportAt: newestImportAt.toISOString(), stale: false },
    },
    signedIn: { status: "available", value: 3 },
    appliedFilters: { status: "available", value: 6 },
    pendingInvites: { status: "available", value: 4 },
    newFeedback: { status: "available", value: 5 },
  });
});
