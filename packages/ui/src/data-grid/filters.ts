// Filter state of the data grid: values by column id, with empty values dropped so a column
// either has a filter the caller must apply or has none.

/** How a column is filtered. The grid only collects the input; the caller applies it. */
export type DataGridFilter =
  /** Odds prefix, e.g. "2.1" for odds from 2.1 up to 2.2; read it with parseOddsPrefix. */
  | { type: "oddsPrefix" }
  /** Odds as typed, e.g. "2.1" or "2,1", passed on as they are: the caller's API reads them. */
  | { type: "odds" }
  /** Text the value contains. */
  | { type: "text" }
  | { type: "select"; options: readonly DataGridSelectOption[] }
  /** Calendar dates as YYYY-MM-DD, both ends inclusive; an empty end is open. */
  | { type: "dateRange" };

export type DataGridSelectOption = { value: string; label: string };
export type DateRangeFilterValue = { from: string; to: string };
export type DataGridFilterValue = string | DateRangeFilterValue;
/** Filter values by column id. A column without a value is not filtered. */
export type DataGridFilterValues = Readonly<Record<string, DataGridFilterValue>>;

export const EMPTY_DATE_RANGE: DateRangeFilterValue = { from: "", to: "" };

function isEmptyFilterValue(value: DataGridFilterValue | undefined): boolean {
  if (value === undefined) return true;
  return typeof value === "string" ? value === "" : value.from === "" && value.to === "";
}

/** The date range of a column, or an empty one when it has none. */
export function dateRangeValue(value: DataGridFilterValue | undefined): DateRangeFilterValue {
  return typeof value === "object" ? value : EMPTY_DATE_RANGE;
}

/** New filter values with one column changed; an empty value removes the column's filter. */
export function withFilterValue(
  filters: DataGridFilterValues,
  columnId: string,
  value: DataGridFilterValue,
): DataGridFilterValues {
  const { [columnId]: _previous, ...others } = filters;
  return isEmptyFilterValue(value) ? others : { ...others, [columnId]: value };
}
