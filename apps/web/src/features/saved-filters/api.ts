import {
  type SavedFilterPage,
  savedFilterPageSchema,
  savedFilterRenameSchema,
} from "@smart-bet/contracts";
import type { SavedFiltersClient } from "@smart-bet/core";
import { type ApiCallDeps, apiCalls, apiClient } from "@smart-bet/web-platform/server";
import { z } from "zod";
import { type ChangeErrorKey, changeErrorKey, type ListErrorKey, listErrorKey } from "./errors.ts";

// Server side: the user's saved filters, read and changed through /api/saved-filters with the
// browser's cookie and address, and for a change its Origin.

export type ListResult = { ok: true; page: SavedFilterPage } | { ok: false; error: ListErrorKey };

const listing = apiCalls(listErrorKey);

/** GET /api/saved-filters: one page of the user's filters, newest first. */
export async function listSavedFilters(
  cursor: string | undefined,
  deps: ApiCallDeps,
): Promise<ListResult> {
  const call = "GET /api/saved-filters";
  const { requestId } = deps.request;
  return listing.calling(call, deps.request, "read", async (options): Promise<ListResult> => {
    const res = await apiClient<SavedFiltersClient>(deps.apiUrl, deps.fetch).api[
      "saved-filters"
    ].$get({ query: cursor === undefined ? {} : { cursor } }, options);
    if (res.status !== 200) return listing.refusal(res, call, requestId);
    const body = await listing.readBody(res, savedFilterPageSchema, call, requestId);
    return body.ok ? { ok: true, page: body.data } : body;
  });
}

export type ChangeResult = { ok: true } | { ok: false; error: ChangeErrorKey };

const changing = apiCalls(changeErrorKey);

const idSchema = z.uuid();

/** PATCH /api/saved-filters/{id}: a new name for one of the user's filters. */
export async function renameSavedFilter(
  input: { id: string; name: string },
  deps: ApiCallDeps,
): Promise<ChangeResult> {
  // No ID of a filter of the user's is anything but a UUID.
  if (!idSchema.safeParse(input.id).success) return changing.failed("notFound");
  const body = savedFilterRenameSchema.safeParse({ name: input.name });
  if (!body.success) return changing.failed("invalid");
  const call = "PATCH /api/saved-filters/{id}";
  const { requestId } = deps.request;
  return changing.calling(call, deps.request, "write", async (options): Promise<ChangeResult> => {
    const res = await apiClient<SavedFiltersClient>(deps.apiUrl, deps.fetch).api["saved-filters"][
      ":id"
    ].$patch({ param: { id: input.id }, json: body.data }, options);
    // The page reads the new name again; the answer's body is not needed.
    return res.status === 200 ? { ok: true } : changing.refusal(res, call, requestId);
  });
}

/** DELETE /api/saved-filters/{id}: removes one of the user's filters. */
export async function deleteSavedFilter(
  input: { id: string },
  deps: ApiCallDeps,
): Promise<ChangeResult> {
  if (!idSchema.safeParse(input.id).success) return changing.failed("notFound");
  const call = "DELETE /api/saved-filters/{id}";
  const { requestId } = deps.request;
  return changing.calling(
    call,
    deps.request,
    "write",
    async ({ headers, init }): Promise<ChangeResult> => {
      // No body, but the API takes cookie-authenticated writes only as JSON.
      const options = { headers: { ...headers, "content-type": "application/json" }, init };
      const res = await apiClient<SavedFiltersClient>(deps.apiUrl, deps.fetch).api["saved-filters"][
        ":id"
      ].$delete({ param: { id: input.id } }, options);
      if (res.status !== 204) return changing.refusal(res, call, requestId);
      return { ok: true };
    },
  );
}
