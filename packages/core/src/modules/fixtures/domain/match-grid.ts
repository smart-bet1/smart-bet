// The historical match grid: one row per fixture, one price per odds column, as of a moment
// (docs/architecture/match-grid-read-model.md).

/** Where each odds column of the grid reads its price: one market, line and outcome. */
export const GRID_COLUMNS = {
  home: { market: "1x2", line: "", outcome: "home" },
  draw: { market: "1x2", line: "", outcome: "draw" },
  away: { market: "1x2", line: "", outcome: "away" },
  over2_5: { market: "totals", line: "2.5", outcome: "over" },
  under2_5: { market: "totals", line: "2.5", outcome: "under" },
  bttsYes: { market: "btts", line: "", outcome: "yes" },
  bttsNo: { market: "btts", line: "", outcome: "no" },
  asianHome0: { market: "asian_handicap", line: "0", outcome: "home" },
  asianAway0: { market: "asian_handicap", line: "0", outcome: "away" },
  over1_5: { market: "totals", line: "1.5", outcome: "over" },
  under1_5: { market: "totals", line: "1.5", outcome: "under" },
  over3_5: { market: "totals", line: "3.5", outcome: "over" },
  under3_5: { market: "totals", line: "3.5", outcome: "under" },
  homeOrDraw: { market: "double_chance", line: "", outcome: "home_or_draw" },
  awayOrDraw: { market: "double_chance", line: "", outcome: "away_or_draw" },
} as const satisfies Record<string, { market: string; line: string; outcome: string }>;

export type GridColumn = keyof typeof GRID_COLUMNS;

export const gridColumns = Object.keys(GRID_COLUMNS) as GridColumn[];

/** One grid row. A price is the exact decimal as stored; null when the market is not known. */
export type GridRow = {
  id: string;
  kickoffAt: Date;
  championship: { id: string; name: string };
  home: { id: string; name: string };
  away: { id: string; name: string };
  result: { homeGoals: number; awayGoals: number } | null;
  odds: Record<GridColumn, string | null>;
};

/** Keyset position: the last row of a page; the next page starts after it. */
export type GridCursor = { kickoffAt: Date; id: string };

/** A price range closed at `from` and open at `to`, as exact decimal strings. */
export type PriceRange = { from: string; to: string };

/** Odds as the column filter takes them: up to five whole digits and four decimals. */
const PREFIX = /^(\d{1,5})(?:\.(\d{0,4}))?$/;

/**
 * The range an odds prefix selects: every price that starts with it, so "2.1" is
 * 2.1 <= price < 2.2 and "2" or "2." is 2 <= price < 3. Null for anything else. String
 * arithmetic keeps the bounds exact (ADR-003, "Odds are exact decimals").
 */
export function oddsPrefixRange(prefix: string): PriceRange | null {
  const match = PREFIX.exec(prefix);
  if (!match) return null;
  const whole = match[1] ?? "";
  const decimals = match[2] ?? "";
  const next = (BigInt(whole + decimals) + 1n).toString().padStart(decimals.length + 1, "0");
  const withPoint = (digits: string) =>
    decimals.length === 0
      ? digits
      : `${digits.slice(0, -decimals.length)}.${digits.slice(-decimals.length)}`;
  return { from: withPoint(whole + decimals), to: withPoint(next) };
}
