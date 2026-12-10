import { z } from "zod";

// The historical match grid (docs/architecture/match-grid-read-model.md): settled matches with
// their prices as of a moment and how each priced outcome settled.

/** The grid's odds columns, in display order; each is one market, line and outcome. */
export const matchGridColumns = [
  "home",
  "draw",
  "away",
  "over2_5",
  "under2_5",
  "bttsYes",
  "bttsNo",
  "asianHome0",
  "asianAway0",
  "over1_5",
  "under1_5",
  "over3_5",
  "under3_5",
  "homeOrDraw",
  "awayOrDraw",
] as const;
export type MatchGridColumn = (typeof matchGridColumns)[number];

/** Which side the team filter's team plays on. */
export const teamSides = ["home", "away", "either"] as const;
export type TeamSide = (typeof teamSides)[number];

/** How an outcome settled on the regular-time score; a refund returns the stake. */
export const outcomeSettlements = ["win", "lose", "refund"] as const;

/** `<kickoffAt ISO instant>_<fixture id>` of the last row of a page: the next starts after it. */
export const matchGridCursorSchema = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/,
    "expected a cursor",
  )
  .transform((cursor) => {
    const split = cursor.indexOf("_");
    return { kickoffAt: new Date(cursor.slice(0, split)), id: cursor.slice(split + 1) };
  })
  .refine(({ kickoffAt }) => !Number.isNaN(kickoffAt.getTime()), "expected a cursor");

export const matchGridCursor = (row: { kickoffAt: string; id: string }): string =>
  `${row.kickoffAt}_${row.id}`;

const MATCH_GRID_PAGE_MAX = 100;
export const MATCH_GRID_PAGE_DEFAULT = 50;

/**
 * An odds filter value as typed: a comma is read as the decimal point, so "2,1" is "2.1". Which
 * values are valid, and which prices they match, the API decides (GLOSSARY, "Odds filter").
 */
const oddsFilterValueSchema = z
  .string()
  .trim()
  .max(16)
  .transform((value) => value.replace(",", "."))
  .meta({ description: "Decimal odds, e.g. 2.1 or 2,1; matches prices within 0.001 of it" });

const oddsFilters = Object.fromEntries(
  matchGridColumns.map((column) => [column, oddsFilterValueSchema.optional()]),
) as { [C in MatchGridColumn]: z.ZodOptional<typeof oddsFilterValueSchema> };

/** An instant, or a date `YYYY-MM-DD` read as the start of that day in UTC. */
const momentSchema = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })])
  .transform((value) => new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value));

/**
 * Query of GET /api/matches: every filter given must match. `from` is included and `to` is not.
 * `asOf` defaults to now; pass the asOf of the first page to the next ones.
 */
export const matchGridQuerySchema = z
  .object({
    cursor: matchGridCursorSchema.optional(),
    limit: z.coerce.number().int().min(1).max(MATCH_GRID_PAGE_MAX).optional(),
    asOf: z.iso
      .datetime({ offset: true })
      .transform((value) => new Date(value))
      .optional(),
    championshipId: z.uuid().optional(),
    teamId: z.uuid().optional(),
    side: z.enum(teamSides).optional(),
    from: momentSchema.optional(),
    to: momentSchema.optional(),
    ...oddsFilters,
  })
  .refine((query) => query.side === undefined || query.teamId !== undefined, {
    message: "side needs teamId",
    path: ["side"],
  })
  .refine((query) => !query.from || !query.to || query.from < query.to, {
    message: "from must be before to",
    path: ["to"],
  });
export type MatchGridQuery = z.output<typeof matchGridQuerySchema>;

const named = z.object({ id: z.uuid(), name: z.string() });

/** One settled match: a price per column as an exact decimal string, null when none is known. */
export const matchGridRowSchema = z.object({
  id: z.uuid(),
  kickoffAt: z.iso.datetime(),
  championship: named,
  home: named,
  away: named,
  /** Regular-time score. */
  result: z.object({ homeGoals: z.number().int(), awayGoals: z.number().int() }),
  odds: z.record(z.enum(matchGridColumns), z.string().nullable()),
  /** How each column's outcome settled on the result, whether or not it has a price. */
  outcomes: z.record(z.enum(matchGridColumns), z.enum(outcomeSettlements)),
});
export type MatchGridRow = z.infer<typeof matchGridRowSchema>;

/** Response of GET /api/matches: newest kickoff first; nextCursor is null on the last page. */
export const matchGridPageSchema = z.object({
  /** The moment the page shows: only prices and results known before it. */
  asOf: z.iso.datetime(),
  /** Samples below it are small (GLOSSARY, "Small sample"). */
  smallSampleThreshold: z.number().int().positive(),
  rows: z.array(matchGridRowSchema),
  nextCursor: z.string().nullable(),
});
export type MatchGridPage = z.infer<typeof matchGridPageSchema>;
