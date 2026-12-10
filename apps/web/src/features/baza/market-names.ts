import { type MatchGridColumn, matchGridColumns } from "@smart-bet/contracts";
import { useTranslations } from "next-intl";

// Market names as the grid's headers say them, for the mode switch and the markets picker; works
// in server and client components alike.

/** Names markets by their column headers, e.g. "П1, X"; a name that is not a column, as written. */
export function useMarketNames(): (markets: readonly string[]) => string {
  const t = useTranslations("Baza.columns");
  return (markets) =>
    markets
      .map((market) =>
        (matchGridColumns as readonly string[]).includes(market)
          ? t(market as MatchGridColumn)
          : market,
      )
      .join(", ");
}
