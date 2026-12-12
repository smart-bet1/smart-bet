import type { filterAppliedSchema } from "@smart-bet/contracts";
import type { z } from "zod";
import { Refusal } from "../../../platform/errors/index.ts";
import type { Logger } from "../../../platform/logger/index.ts";
import { hasPermission, type Role } from "../../access/index.ts";

type Filter = z.output<typeof filterAppliedSchema>;

export class FilterAppliedRefusal extends Refusal<"futureAsOf"> {}

export type FilterAppliedDeps = {
  now: () => Date;
  search: (filter: Filter, asOf: Date) => Promise<unknown>;
  record: (accountId: string, at: Date) => Promise<void>;
  log: Pick<Logger, "warn">;
};

export async function applyFilter(
  { now, search, record, log }: FilterAppliedDeps,
  account: { id: string; role: Role },
  filter: Filter,
): Promise<void> {
  const at = now();
  const asOf = filter.asOf ?? at;
  if (asOf > at) throw new FilterAppliedRefusal("futureAsOf", "Expected asOf no later than now");
  try {
    await search(filter, asOf);
  } catch {
    // Driver errors may include query values; this operation never logs the submitted filters.
    throw new Error("Baza filter search failed");
  }
  if (hasPermission(account.role, "admin.access")) return;
  try {
    await record(account.id, at);
  } catch {
    log.warn("Baza filter usage write failed");
  }
}
