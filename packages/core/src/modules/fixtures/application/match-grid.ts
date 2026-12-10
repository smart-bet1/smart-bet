import type { GridColumn, GridCursor, GridRow, PriceWindow } from "../domain/match-grid.ts";

/** Every filter given must match. A price window applies to the column's price as of `asOf`. */
export type GridFilter = {
  championshipId?: string | undefined;
  /** The team at home or away. */
  teamId?: string | undefined;
  prices?: { column: GridColumn; window: PriceWindow }[] | undefined;
};

export type GridPage = {
  /** Only prices and results whose availableAt is before it are shown. */
  asOf: Date;
  filter: GridFilter;
  cursor?: GridCursor | undefined;
  limit: number;
};

/** Reads grid rows newest kickoff first, then by ID descending. */
export interface MatchGridReader {
  list(page: GridPage): Promise<GridRow[]>;
}

/** One page of the grid and whether more follow; asks for one row more than the page holds. */
export async function listMatchGrid(
  deps: { reader: MatchGridReader },
  page: GridPage,
): Promise<{ rows: GridRow[]; more: boolean }> {
  const rows = await deps.reader.list({ ...page, limit: page.limit + 1 });
  return { rows: rows.slice(0, page.limit), more: rows.length > page.limit };
}
