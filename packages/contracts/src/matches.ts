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

/** How an outcome settled on the regular-time score (GLOSSARY, "Settlement"); void returns the stake. */
export const outcomeSettlements = ["win", "loss", "void"] as const;

const INSTANT = String.raw`\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z`;
const UUID = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";

/**
 * `<asOf ISO instant>_<kickoffAt ISO instant>_<fixture id>`: the moment of the first page and the
 * last row of this one. The next page starts after that row; every page is read as of the same
 * moment, though records imported later with an earlier availableAt (ADR-011) can still appear.
 */
export const matchGridCursorSchema = z
  .string()
  .regex(new RegExp(`^${INSTANT}_${INSTANT}_${UUID}$`), "expected a cursor")
  .transform((cursor) => {
    const [asOf = "", kickoffAt = "", id = ""] = cursor.split("_");
    return { asOf: new Date(asOf), kickoffAt: new Date(kickoffAt), id };
  })
  .refine(
    ({ asOf, kickoffAt }) => !Number.isNaN(asOf.getTime()) && !Number.isNaN(kickoffAt.getTime()),
    "expected a cursor",
  );

export const matchGridCursor = (asOf: string, row: { kickoffAt: string; id: string }): string =>
  `${asOf}_${row.kickoffAt}_${row.id}`;

const MATCH_GRID_PAGE_MAX = 100;
export const MATCH_GRID_PAGE_DEFAULT = 50;

/** Odds as a column filter takes them: up to five whole digits and four decimals. */
const ODDS_FILTER_VALUE = /^\d{1,5}(?:\.\d{1,4})?$/;

/**
 * Whether a value (dot decimal) is odds a column filter takes: a plain decimal above 1, compared
 * as text, so no floating-point rounding decides it.
 */
export function isOddsFilterValue(value: string): boolean {
  if (!ODDS_FILTER_VALUE.test(value)) return false;
  const [whole = "", fraction = ""] = value.split(".");
  const units = whole.replace(/^0+/, "");
  if (units.length !== 1) return units.length > 1;
  return units > "1" || (units === "1" && /[1-9]/.test(fraction));
}

/** An odds filter value as typed: a comma is read as the decimal point, so "2,1" is "2.1". */
const oddsFilterValueSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(",", "."))
  .refine(isOddsFilterValue, "expected decimal odds above 1, e.g. 2.1")
  .meta({
    description:
      "Decimal odds above 1 with up to four decimals, e.g. 2.1 or 2,1; matches prices within " +
      "0.001 of it, both ends included",
  });

const oddsFilters = Object.fromEntries(
  matchGridColumns.map((column) => [column, oddsFilterValueSchema.optional()]),
) as { [C in MatchGridColumn]: z.ZodOptional<typeof oddsFilterValueSchema> };

/** An instant, or a date `YYYY-MM-DD` read as the start of that day in UTC. */
const momentSchema = (description: string) =>
  z
    .union([z.iso.date(), z.iso.datetime({ offset: true })])
    .transform((value) => new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value))
    .meta({ description: `${description}; a date means the start of that day in UTC` });

/**
 * Query of GET /api/matches: every filter given must match. `from` is included and `to` is not.
 * `asOf` defaults to now and may not be later than now. A next page is asked for with the cursor
 * alone: it carries the first page's asOf, and an asOf given with it must be the same moment.
 */
export const matchGridQuerySchema = z
  .object({
    cursor: matchGridCursorSchema.optional(),
    limit: z.coerce.number().int().min(1).max(MATCH_GRID_PAGE_MAX).optional(),
    asOf: z.iso
      .datetime({ offset: true })
      .transform((value) => new Date(value))
      .optional()
      .meta({
        description:
          "The moment the search is read as of; defaults to now and may not be later than now.",
      }),
    championshipId: z.uuid().optional(),
    teamId: z.uuid().optional(),
    side: z.enum(teamSides).optional(),
    from: momentSchema("Kickoff at or after this instant").optional(),
    to: momentSchema("Kickoff before this instant, which is excluded").optional(),
    ...oddsFilters,
  })
  .refine((query) => query.side === undefined || query.teamId !== undefined, {
    message: "side needs teamId",
    path: ["side"],
  })
  .refine(({ cursor, asOf }) => !cursor || !asOf || cursor.asOf.getTime() === asOf.getTime(), {
    message: "asOf differs from the cursor's",
    path: ["asOf"],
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
