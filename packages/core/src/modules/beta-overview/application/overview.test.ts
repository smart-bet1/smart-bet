import { expect, it, vi } from "vitest";
import { type OverviewSources, readOverview } from "./overview.ts";

const now = new Date("2026-12-07T12:00:00Z");
const from = new Date("2026-11-30T12:00:00Z");

it.each(["freshness", "signedIn", "appliedFilters", "pendingInvites", "newFeedback"] as const)(
  "marks a failure of %s unavailable without hiding the other sources",
  async (source) => {
    const sources = {
      freshness: vi.fn(async () => ({ newestImportAt: null, stale: true })),
      signedIn: vi.fn(async (_from: Date, _now: Date) => 0),
      appliedFilters: vi.fn(async (_from: Date, _now: Date) => 3),
      pendingInvites: vi.fn(async (_now: Date) => 1),
      newFeedback: vi.fn(async () => 2),
    } satisfies OverviewSources;
    const err = new Error("source read failed");
    sources[source].mockRejectedValueOnce(err);
    const warn = vi.fn();

    expect(await readOverview(sources, now, { warn })).toEqual({
      freshness: { status: "available", value: { newestImportAt: null, stale: true } },
      signedIn: { status: "available", value: 0 },
      appliedFilters: { status: "available", value: 3 },
      pendingInvites: { status: "available", value: 1 },
      newFeedback: { status: "available", value: 2 },
      [source]: { status: "unavailable" },
    });
    expect(sources.signedIn).toHaveBeenCalledExactlyOnceWith(from, now);
    expect(sources.appliedFilters).toHaveBeenCalledExactlyOnceWith(from, now);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      { source, err },
      "Beta overview source unavailable",
    );
  },
);
