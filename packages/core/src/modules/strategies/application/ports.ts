import type { SavedFilterMode, SavedFilterState } from "@smart-bet/contracts";

// Interfaces this module's use cases need; infrastructure/ implements them.

/** A stored saved filter; its state is read back with the contract's schema. */
export type StoredFilter = {
  id: string;
  ownerId: string;
  name: string;
  mode: SavedFilterMode;
  state: SavedFilterState;
  createdAt: Date;
  updatedAt: Date;
};

export type NewSavedFilter = Pick<StoredFilter, "ownerId" | "name" | "mode" | "state">;

/** Keyset position: filters strictly after this one, newest first. */
export type SavedFilterCursor = { createdAt: Date; id: string };

export type SavedFilterStore = {
  /**
   * Stores the filter unless its owner already keeps `limit` of them; null, storing nothing, then.
   * Two saves by one owner at once cannot both pass the count.
   */
  create: (filter: NewSavedFilter, limit: number) => Promise<StoredFilter | null>;
  /** The owner's filters by createdAt, then id, both descending; at most `limit`. */
  list: (query: {
    ownerId: string;
    cursor?: SavedFilterCursor | undefined;
    limit: number;
  }) => Promise<StoredFilter[]>;
  /** Null when the owner has no filter with this ID. */
  rename: (ownerId: string, id: string, name: string) => Promise<StoredFilter | null>;
  /** False when the owner has no filter with this ID. */
  remove: (ownerId: string, id: string) => Promise<boolean>;
};
