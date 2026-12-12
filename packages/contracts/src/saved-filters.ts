import { z } from "zod";
import { createdAtCursorSchema } from "./cursor.ts";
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
 * A rolling kickoff period, in place of a fixed range: the last 7 or 30 days, the last 3 months,
 * or this year, each through today. Kept as its name, so a filter opened on a later day covers
 * the days up to that day; the page resolves it to days in the user's zone before it asks the API.
 */
export const datePeriods = ["7d", "30d", "3m", "ytd"] as const;
export type DatePeriod = (typeof datePeriods)[number];

export const isDatePeriod = (value: string | undefined): value is DatePeriod =>
  (datePeriods as readonly (string | undefined)[]).includes(value);

/**
 * The corridor's filters as the query of GET /api/matches/summary takes them: odds per column,
 * championship, team with its side, and the kickoff range or, in its place, a rolling period.
 * Checked by that query's own schema, so a saved filter always replays. Values are kept as sent,
 * except the kickoff range: stored as UTC instants, so a saved range is the same moments wherever
 * it is read.
 */
const corridorFiltersSchema = z
  .strictObject({
    championshipId: filterValue,
    teamId: filterValue,
    side: filterValue,
    from: filterValue,
    to: filterValue,
    period: z.enum(datePeriods).optional(),
    ...(Object.fromEntries(matchGridColumns.map((column) => [column, filterValue])) as Record<
      MatchGridColumn,
      typeof filterValue
    >),
  })
  .superRefine(({ period, ...filters }, ctx) => {
    if (period !== undefined && (filters.from !== undefined || filters.to !== undefined))
      ctx.addIssue({
        code: "custom",
        message: "a period replaces from and to; give one or the other",
        path: ["period"],
      });
    const checked = matchSummaryQuerySchema.safeParse(filters);
    if (checked.success) return;
    for (const issue of checked.error.issues)
      ctx.addIssue({ code: "custom", message: issue.message, path: issue.path });
  })
  .transform(({ from, to, ...filters }) => {
    // The summary's schema read them above; a date means the start of that day in UTC.
    const instant = (value: string) =>
      new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value).toISOString();
    return {
      ...filters,
      ...(from === undefined ? {} : { from: instant(from) }),
      ...(to === undefined ? {} : { to: instant(to) }),
    };
  });

/** A saved filter's state: its schema version and the filters. */
export const savedFilterStateSchema = z.strictObject({
  version: z.literal(SAVED_FILTER_STATE_VERSION, {
    error: `unsupported filter state version; expected ${SAVED_FILTER_STATE_VERSION}`,
  }),
  filters: corridorFiltersSchema,
});
export type SavedFilterState = z.infer<typeof savedFilterStateSchema>;

const nameSchema = z.string().trim().min(1).max(SAVED_FILTER_NAME_MAX_LENGTH);

/** Body of POST /api/saved-filters. */
export const savedFilterCreateSchema = z.strictObject({
  name: nameSchema,
  mode: z.enum(savedFilterModes),
  state: savedFilterStateSchema,
});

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

const SAVED_FILTER_PAGE_MAX = 100;
export const SAVED_FILTER_PAGE_DEFAULT = 50;

/** Query of GET /api/saved-filters. */
export const savedFilterQuerySchema = z.object({
  cursor: createdAtCursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(SAVED_FILTER_PAGE_MAX).optional(),
});

/** Response of GET /api/saved-filters: newest first; nextCursor is null on the last page. */
export const savedFilterPageSchema = z.object({
  filters: z.array(savedFilterSchema),
  nextCursor: z.string().nullable(),
});
export type SavedFilterPage = z.infer<typeof savedFilterPageSchema>;
