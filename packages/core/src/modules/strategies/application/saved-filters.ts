import type { NewSavedFilter, SavedFilterCursor, SavedFilterStore, StoredFilter } from "./ports.ts";

// A user's saved filters. Each use case sees only the owner's own filters: another user's filter
// reads as missing, so its ID tells nothing.

export class SavedFilterLimitReached extends Error {
  override name = "SavedFilterLimitReached";
  readonly limit: number;
  constructor(limit: number) {
    super(`At most ${limit} saved filters per user`);
    this.limit = limit;
  }
}

/** Saves a filter for its owner; throws SavedFilterLimitReached when the owner keeps `limit`. */
export async function saveFilter(
  deps: { store: SavedFilterStore; limit: number },
  filter: NewSavedFilter,
): Promise<StoredFilter> {
  const saved = await deps.store.create(filter, deps.limit);
  if (!saved) throw new SavedFilterLimitReached(deps.limit);
  return saved;
}

/** One page of the owner's filters, newest first, and whether more follow. */
export async function listSavedFilters(
  store: SavedFilterStore,
  page: { ownerId: string; cursor?: SavedFilterCursor | undefined; limit: number },
): Promise<{ filters: StoredFilter[]; more: boolean }> {
  const filters = await store.list({ ...page, limit: page.limit + 1 });
  return { filters: filters.slice(0, page.limit), more: filters.length > page.limit };
}

export const renameSavedFilter = (
  store: SavedFilterStore,
  input: { ownerId: string; id: string; name: string },
): Promise<StoredFilter | null> => store.rename(input.ownerId, input.id, input.name);

export const deleteSavedFilter = (
  store: SavedFilterStore,
  input: { ownerId: string; id: string },
): Promise<boolean> => store.remove(input.ownerId, input.id);
