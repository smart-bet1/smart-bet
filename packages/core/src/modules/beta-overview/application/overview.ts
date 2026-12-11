import type { BetaOverview } from "@smart-bet/contracts";
import type { Logger } from "../../../platform/logger/index.ts";

export type OverviewSources = {
  freshness: (now: Date) => Promise<{ newestImportAt: Date | null; stale: boolean }>;
  signedIn: (from: Date, now: Date) => Promise<number>;
  appliedFilters: (from: Date, now: Date) => Promise<number>;
  pendingInvites: (now: Date) => Promise<number>;
  newFeedback: () => Promise<number>;
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export async function readOverview(
  sources: OverviewSources,
  now: Date,
  log: Pick<Logger, "warn">,
): Promise<BetaOverview> {
  async function read<T>(source: keyof OverviewSources, load: () => Promise<T>) {
    try {
      return { status: "available", value: await load() } as const;
    } catch (err) {
      log.warn({ source, err }, "Beta overview source unavailable");
      return { status: "unavailable" } as const;
    }
  }

  const from = new Date(now.getTime() - WEEK_MS);
  const [freshness, signedIn, appliedFilters, pendingInvites, newFeedback] = await Promise.all([
    read("freshness", async () => {
      const { newestImportAt, stale } = await sources.freshness(now);
      return { newestImportAt: newestImportAt?.toISOString() ?? null, stale };
    }),
    read("signedIn", () => sources.signedIn(from, now)),
    read("appliedFilters", () => sources.appliedFilters(from, now)),
    read("pendingInvites", () => sources.pendingInvites(now)),
    read("newFeedback", sources.newFeedback),
  ]);
  return { freshness, signedIn, appliedFilters, pendingInvites, newFeedback };
}
