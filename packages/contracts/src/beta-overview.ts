import { z } from "zod";

const source = <T extends z.ZodType>(value: T) =>
  z.discriminatedUnion("status", [
    z.object({ status: z.literal("available"), value }),
    z.object({ status: z.literal("unavailable") }),
  ]);

const count = source(z.number().int().nonnegative());

export const betaOverviewSchema = z.object({
  freshness: source(z.object({ newestImportAt: z.iso.datetime().nullable(), stale: z.boolean() })),
  signedIn: count,
  // During an independent admin rollout the previous API does not supply the fifth source.
  appliedFilters: count.default({ status: "unavailable" }),
  pendingInvites: count,
  newFeedback: count,
});

export type BetaOverview = z.infer<typeof betaOverviewSchema>;
