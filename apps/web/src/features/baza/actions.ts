"use server";

import { type FilterAppliedInput, filterAppliedSchema } from "@smart-bet/contracts";
import { apiRequest } from "@smart-bet/web-platform/server";
import { webConfig } from "../../config.ts";
import { isWebFlagOn } from "../../flags.ts";
import { requestTimeZone } from "../../lib/request-time-zone.ts";
import { confirmFilterApplied, type SaveResult, saveFilter } from "./api.ts";
import { bazaSearchFrom } from "./view.ts";

// A server action, not a proxy route: the browser posts to web, which Next checks for a
// same-origin request, and web calls the API with the user's cookie and Origin.

/** Best effort: the Baza navigation does not depend on the answer. */
export async function recordBazaFilterApplied(filters: FilterAppliedInput): Promise<void> {
  if (!filterAppliedSchema.safeParse(filters).success || !(await isWebFlagOn("betaOverview")))
    return;
  const { apiUrl, clientIp } = webConfig();
  await confirmFilterApplied(filters, { apiUrl, request: await apiRequest(clientIp) });
}

/** Saves the page's filters under a name; the days are read in the browser's zone. */
export async function saveBazaFilter(name: unknown, search: unknown): Promise<SaveResult> {
  // Anyone can call an action with any values: only a name and a search object go on.
  if (typeof name !== "string" || typeof search !== "object" || search === null)
    return { ok: false, error: "invalid" };
  const { apiUrl, clientIp } = webConfig();
  // bazaSearchFrom keeps only the page's keys, and of them only strings: the cast is checked there.
  const params = search as Readonly<Record<string, string | undefined>>;
  return saveFilter(
    { name, search: bazaSearchFrom(params) },
    { apiUrl, request: await apiRequest(clientIp), timeZone: await requestTimeZone() },
  );
}
