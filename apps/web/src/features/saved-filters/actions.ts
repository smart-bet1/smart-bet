"use server";

import { apiRequest } from "@smart-bet/web-platform/server";
import { webConfig } from "../../config.ts";
import { type ChangeResult, deleteSavedFilter, renameSavedFilter } from "./api.ts";

// Server actions, not proxy routes: the browser posts to web, which Next checks for a same-origin
// request, and web calls the API with the user's cookie and Origin. The API keeps each filter to
// its owner, so another user's ID answers as not found.

const deps = async () => {
  const { apiUrl, clientIp } = webConfig();
  return { apiUrl, request: await apiRequest(clientIp) };
};

/** Renames one of the user's saved filters. */
export async function renameFilter(id: unknown, name: unknown): Promise<ChangeResult> {
  // Anyone can call an action with any values: only strings go on, checked again in api.ts. No
  // filter of the user's has an ID that is not a string, so such an ID is not found.
  if (typeof id !== "string") return { ok: false, error: "notFound" };
  if (typeof name !== "string") return { ok: false, error: "invalid" };
  return renameSavedFilter({ id, name }, await deps());
}

/** Deletes one of the user's saved filters. */
export async function deleteFilter(id: unknown): Promise<ChangeResult> {
  if (typeof id !== "string") return { ok: false, error: "notFound" };
  return deleteSavedFilter({ id }, await deps());
}
