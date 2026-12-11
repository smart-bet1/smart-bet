import { errorKeyByCode, type SharedErrorKey } from "@smart-bet/web-platform";

// Maps answers of /api/saved-filters to message keys under "SavedFilters" in messages/ru.json.
// A 404 without a code is the savedFilters or matchGrid flag turned off after the page checked.

/** Keys under "SavedFilters.errors" for the list; "link" is a page link the API refused. */
export type ListErrorKey = SharedErrorKey | "link";

export const listErrorKey: (status: number, body: unknown) => ListErrorKey =
  errorKeyByCode<ListErrorKey>({ BAD_REQUEST: "link" });

/** Keys under "SavedFilters.change.errors" for a rename or a delete. */
export type ChangeErrorKey = SharedErrorKey | "invalid" | "notFound";

export const changeErrorKey: (status: number, body: unknown) => ChangeErrorKey =
  errorKeyByCode<ChangeErrorKey>({
    BAD_REQUEST: "invalid",
    SAVED_FILTER_NOT_FOUND: "notFound",
  });
