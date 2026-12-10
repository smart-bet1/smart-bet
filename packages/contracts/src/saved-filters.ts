import { z } from "zod";
import { type MatchGridColumn, matchGridColumns, matchSummaryQuerySchema } from "./matches.ts";

// Saved filters: a user's named views of the База grid. Only the search filters are kept, never
// the page, the asOf moment or how the page is drawn, so a saved filter read again as of the same
// moment selects the same matches.

/** What a saved filter filters; the corridor of the База grid is the only one so far. */
export const savedFilterModes = ["corridor"] as const;
export type SavedFilterMode = (typeof savedFilterModes)[number];

/** The filter state version this API writes and reads. */
export const SAVED_FILTER_STATE_VERSION = 1;

export const SAVED_FILTER_NAME_MAX_LENGTH = 100;

const filterValue = z.string().optional();

/**
 * The corridor's filters as the query of GET /api/matches/summary takes them, values as sent:
 * odds per column, championship, team with its side, and the kickoff range. Checked by that
 * query's own schema, so a saved filter always replays.
 */
const corridorFiltersSchema = z
  .strictObject({
    championshipId: filterValue,
    teamId: filterValue,
    side: filterValue,
    from: filterValue,
    to: filterValue,
    ...(Object.fromEntries(matchGridColumns.map((column) => [column, filterValue])) as Record<
      MatchGridColumn,
      typeof filterValue
    >),
  })
  .superRefine((filters, ctx) => {
    const checked = matchSummaryQuerySchema.safeParse(filters);
    if (checked.success) return;
    for (const issue of checked.error.issues)
      ctx.addIssue({ code: "custom", message: issue.message, path: issue.path });
  });
export type CorridorFilters = z.infer<typeof corridorFiltersSchema>;

/** A saved filter's state: its schema version and the filters. */
export const savedFilterStateSchema = z.strictObject({
  version: z.literal(SAVED_FILTER_STATE_VERSION, {
    error: `unsupported filter state version; expected ${SAVED_FILTER_STATE_VERSION}`,
  }),
  filters: corridorFiltersSchema,
});
export type SavedFilterState = z.infer<typeof savedFilterStateSchema>;

/** The query of GET /api/matches and its summary that a saved filter's state stands for. */
export const matchQueryOfSavedFilter = (state: SavedFilterState): Record<string, string> =>
  Object.fromEntries(
    Object.entries(state.filters).filter((entry): entry is [string, string] => !!entry[1]),
  );

const nameSchema = z.string().trim().min(1).max(SAVED_FILTER_NAME_MAX_LENGTH);

/** Body of POST /api/saved-filters. */
export const savedFilterCreateSchema = z.strictObject({
  name: nameSchema,
  mode: z.enum(savedFilterModes),
  state: savedFilterStateSchema,
});
export type SavedFilterCreate = z.infer<typeof savedFilterCreateSchema>;

/** Body of PATCH /api/saved-filters/{id}. */
export const savedFilterRenameSchema = z.strictObject({ name: nameSchema });

/** One saved filter as its owner reads it. */
export const savedFilterSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  mode: z.enum(savedFilterModes),
  state: savedFilterStateSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type SavedFilter = z.infer<typeof savedFilterSchema>;

/** `<createdAt ISO instant>_<filter id>` of the last filter of a page: the next starts after it. */
export const savedFilterCursorSchema = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/,
    "expected a cursor",
  )
  .transform((cursor) => {
    const split = cursor.indexOf("_");
    return { createdAt: new Date(cursor.slice(0, split)), id: cursor.slice(split + 1) };
  })
  .refine(({ createdAt }) => !Number.isNaN(createdAt.getTime()), "expected a cursor");

export const savedFilterCursor = (filter: { createdAt: string; id: string }): string =>
  `${filter.createdAt}_${filter.id}`;

const SAVED_FILTER_PAGE_MAX = 100;
export const SAVED_FILTER_PAGE_DEFAULT = 50;

/** Query of GET /api/saved-filters. */
export const savedFilterQuerySchema = z.object({
  cursor: savedFilterCursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(SAVED_FILTER_PAGE_MAX).optional(),
});

/** Response of GET /api/saved-filters: newest first; nextCursor is null on the last page. */
export const savedFilterPageSchema = z.object({
  filters: z.array(savedFilterSchema),
  nextCursor: z.string().nullable(),
});
export type SavedFilterPage = z.infer<typeof savedFilterPageSchema>;
