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
 * `<asOf ISO instant>_<kickoffAt ISO instant>_<fixture id>`: the moment of the first page and a
 * row of this one. As `cursor` it is the last row and the next page starts after it; as `before`
 * it is the first row and the previous page ends just before it. Every page is read as of the
 * same moment, though records imported later with an earlier availableAt (ADR-011) can still
 * appear.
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
      "0.001 of it, both ends included; with mode=twins, prices equal to it once both are " +
      "truncated to three decimals",
  });

const oddsFilters = Object.fromEntries(
  matchGridColumns.map((column) => [column, oddsFilterValueSchema.optional()]),
) as { [C in MatchGridColumn]: z.ZodOptional<typeof oddsFilterValueSchema> };

/**
 * How the odds values select matches: `corridor`, the default, keeps prices near each value
 * (GLOSSARY, "Odds filter"); `twins` keeps the exact twins of the values on the chosen markets
 * (GLOSSARY, "Exact twins").
 */
const matchSearchModes = ["corridor", "twins"] as const;

/** The markets a twins search compares when it names none: 1X2. */
export const DEFAULT_TWIN_MARKETS = ["home", "draw", "away"] as const satisfies MatchGridColumn[];

/** Odds columns as a comma-separated list, each named once, e.g. `home,draw,away`. */
const twinMarketsSchema = z
  .string()
  .transform((value) => value.split(",").map((column) => column.trim()))
  .pipe(
    z
      .array(z.enum(matchGridColumns))
      .min(1)
      .refine((columns) => new Set(columns).size === columns.length, "a market is named twice"),
  )
  .meta({
    description:
      "With mode=twins, the odds columns that must be twins, comma-separated; defaults to " +
      "home,draw,away. Each needs an odds value, and no other column may have one.",
  });

/** An instant, or a date `YYYY-MM-DD` read as the start of that day in UTC. */
const momentSchema = (description: string) =>
  z
    .union([z.iso.date(), z.iso.datetime({ offset: true })])
    .transform((value) => new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value))
    .meta({ description: `${description}; a date means the start of that day in UTC` });

const bazaFilterShape = {
  championshipId: z.uuid().optional(),
  teamId: z.uuid().optional(),
  side: z.enum(teamSides).optional(),
  from: momentSchema("Kickoff at or after this instant").optional(),
  to: momentSchema("Kickoff before this instant, which is excluded").optional(),
  ...oddsFilters,
};

/** The filters GET /api/matches and its summary share; every filter given must match. */
const matchFilterShape = {
  ...bazaFilterShape,
  asOf: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value))
    .optional()
    .meta({
      description:
        "The moment the search is read as of; defaults to now and may not be later than now.",
    }),
  mode: z
    .enum(matchSearchModes)
    .optional()
    .meta({
      description:
        "corridor (the default) or twins: how the odds values select matches; a next page " +
        "repeats it, and markets, with the cursor",
    }),
  markets: twinMarketsSchema.optional(),
};

type TwinsFields = Partial<
  Pick<z.output<z.ZodObject<typeof matchFilterShape>>, "mode" | "markets" | MatchGridColumn>
>;

/** The markets a twins search compares; undefined for a corridor search. */
export const twinMarketsOf = (query: TwinsFields): readonly MatchGridColumn[] | undefined =>
  query.mode === "twins" ? (query.markets ?? DEFAULT_TWIN_MARKETS) : undefined;

/**
 * A twins search needs a value for each chosen market and none for another column; `markets`
 * belongs to a twins search only.
 */
function checkTwins(query: TwinsFields, ctx: z.RefinementCtx) {
  const markets = twinMarketsOf(query);
  if (!markets) {
    if (query.markets !== undefined)
      ctx.addIssue({ code: "custom", message: "markets needs mode=twins", path: ["markets"] });
    return;
  }
  for (const column of matchGridColumns) {
    const chosen = markets.includes(column);
    if (chosen && query[column] === undefined)
      ctx.addIssue({ code: "custom", message: "a twins market needs odds", path: [column] });
    if (!chosen && query[column] !== undefined)
      ctx.addIssue({ code: "custom", message: "not a market of the twins search", path: [column] });
  }
}

type MatchFilterFields = {
  teamId?: string | undefined;
  side?: TeamSide | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
};

type FilterRule = [
  check: (query: MatchFilterFields) => boolean,
  params: { message: string; path: string[] },
];

// The rules between filters, as `refine` arguments, so both queries check them the same way.
const sideNeedsTeam: FilterRule = [
  (query) => query.side === undefined || query.teamId !== undefined,
  { message: "side needs teamId", path: ["side"] },
];
const fromBeforeTo: FilterRule = [
  (query) => !query.from || !query.to || query.from < query.to,
  { message: "from must be before to", path: ["to"] },
];

/** Body of POST /api/baza/filter-applied: select a non-default Baza filter, not a page or view. */
export const filterAppliedSchema = z
  .strictObject({ ...bazaFilterShape, asOf: matchFilterShape.asOf })
  .refine(...sideNeedsTeam)
  .refine(...fromBeforeTo)
  .refine(
    (query) =>
      query.championshipId !== undefined ||
      query.teamId !== undefined ||
      query.from !== undefined ||
      query.to !== undefined ||
      matchGridColumns.some((column) => query[column] !== undefined),
    "expected at least one filter",
  );
export type FilterAppliedInput = z.input<typeof filterAppliedSchema>;

/**
 * Query of GET /api/matches: every filter given must match. With `mode=twins` the odds values
 * select the exact twins on `markets` (1X2 by default) instead of a corridor. `from` is included
 * and `to` is not. `asOf` defaults to now and may not be later than now. A next page repeats
 * the filters, `mode` and `markets` included, with the cursor (`cursor` for the next page,
 * `before` for the previous one, never both); the cursor carries the first page's asOf, and an
 * asOf given with it must be the same moment.
 */
export const matchGridQuerySchema = z
  .object({
    cursor: matchGridCursorSchema.optional().meta({
      description: "A page's nextCursor: the page after it, the rows just older than that row",
    }),
    before: matchGridCursorSchema.optional().meta({
      description:
        "A page's prevCursor: the page before it, the rows just newer than that cursor's row, " +
        "newest first",
    }),
    limit: z.coerce.number().int().min(1).max(MATCH_GRID_PAGE_MAX).optional(),
    ...matchFilterShape,
  })
  .refine(...sideNeedsTeam)
  .refine(({ cursor, before }) => !cursor || !before, {
    message: "cursor and before cannot be combined",
    path: ["before"],
  })
  .refine(
    ({ cursor, before, asOf }) => {
      const paged = cursor ?? before;
      return !paged || !asOf || paged.asOf.getTime() === asOf.getTime();
    },
    { message: "asOf differs from the cursor's", path: ["asOf"] },
  )
  .refine(...fromBeforeTo)
  .superRefine(checkTwins);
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

/**
 * Response of GET /api/matches: newest kickoff first; nextCursor is null on the last page and
 * prevCursor on the first one.
 */
export const matchGridPageSchema = z.object({
  /** The moment the page shows: only prices and results known before it. */
  asOf: z.iso.datetime(),
  /** Samples below it are small (GLOSSARY, "Small sample"). */
  smallSampleThreshold: z.number().int().positive(),
  rows: z.array(matchGridRowSchema),
  /** As `cursor`, the next page. */
  nextCursor: z.string().nullable(),
  /** As `before`, the previous page. */
  prevCursor: z.string().nullable(),
});
export type MatchGridPage = z.infer<typeof matchGridPageSchema>;

/** Query of GET /api/matches/summary: the filters of GET /api/matches, without paging. */
export const matchSummaryQuerySchema = z
  .object(matchFilterShape)
  .refine(...sideNeedsTeam)
  .refine(...fromBeforeTo)
  .superRefine(checkTwins);
export type MatchSummaryQuery = z.output<typeof matchSummaryQuerySchema>;

const profitSchema = z.string().meta({ description: "Exact decimal in stake units, e.g. -1.25" });

/** One grid column's flat-stake bets: one stake unit on its outcome in every match with a price. */
export const outcomeSummarySchema = z.object({
  /** Matches with a price for the outcome; a match without one is not a bet. */
  bets: z.number().int().nonnegative(),
  wins: z.number().int().nonnegative(),
  losses: z.number().int().nonnegative(),
  /** Bets whose stake came back (GLOSSARY, "Settlement"). */
  voids: z.number().int().nonnegative(),
  /** Odds − 1 per win, −1 per loss, 0 per void (GLOSSARY, "Profit"). */
  profit: profitSchema,
  /**
   * Whether the profit's sample, `bets` (voids included), is below smallSampleThreshold
   * (GLOSSARY, "Small sample"). A hit rate, should one be added, needs its own sample and flag.
   */
  smallSample: z.boolean(),
  /**
   * The equity curve (GLOSSARY, "Equity curve"), oldest kickoff first: `profit[k]` is the total after the bet on
   * `matches[match[k]]`.
   */
  equityCurve: z.object({
    match: z.array(z.number().int().nonnegative()),
    profit: z.array(profitSchema),
  }),
});

/**
 * Response of GET /api/matches/summary: flat-stake results of every settled match the filters
 * match as of asOf, not one page of them.
 */
export const matchSummarySchema = z.object({
  /** The moment the summary is read as of: only prices and results known before it. */
  asOf: z.iso.datetime(),
  /** Samples below it are small (GLOSSARY, "Small sample"). */
  smallSampleThreshold: z.number().int().positive(),
  matchCount: z.number().int().nonnegative(),
  /** Every match summed, oldest kickoff first, then by ID; equity curve points refer to it. */
  matches: z.array(z.object({ id: z.uuid(), kickoffAt: z.iso.datetime() })),
  outcomes: z.record(z.enum(matchGridColumns), outcomeSummarySchema),
});
export type MatchSummary = z.infer<typeof matchSummarySchema>;
