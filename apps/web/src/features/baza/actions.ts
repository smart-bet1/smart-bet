"use server";

import { apiRequest } from "@smart-bet/web-platform/server";
import { webConfig } from "../../config.ts";
import { requestTimeZone } from "../../lib/request-time-zone.ts";
import { type SaveResult, saveFilter } from "./api.ts";
import { bazaSearchFrom } from "./view.ts";

// A server action, not a proxy route: the browser posts to web, which Next checks for a
// same-origin request, and web calls the API with the user's cookie and Origin.

/** Saves the page's filters under a name; the days are read in the browser's zone. */
export async function saveBazaFilter(
  name: string,
  search: Record<string, string>,
): Promise<SaveResult> {
  const { apiUrl, clientIp } = webConfig();
  // Only the keys the page reads: the browser's values are not trusted to be a BazaSearch.
  return saveFilter(
    { name, search: bazaSearchFrom(search) },
    { apiUrl, request: await apiRequest(clientIp), timeZone: await requestTimeZone() },
  );
}
