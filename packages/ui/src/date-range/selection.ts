// What a day picked in the range picker does to the range being chosen. Days are calendar dates
// `YYYY-MM-DD`, "" for an open end; as strings they compare in calendar order.

export type DayRange = { from: string; to: string };
/** The end of the range the next picked day sets. */
export type RangeEnd = "from" | "to";

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The range after `day` is picked for `end`, and the end the next pick sets. A start after the
 * end, or an end before the start, begins a new range from that day.
 */
export function pickDay(
  range: DayRange,
  end: RangeEnd,
  day: string,
): { range: DayRange; next: RangeEnd } {
  if (end === "from") {
    const to = range.to !== "" && range.to < day ? "" : range.to;
    return { range: { from: day, to }, next: "to" };
  }
  if (range.from !== "" && day < range.from) return { range: { from: day, to: "" }, next: "to" };
  return { range: { from: range.from, to: day }, next: "from" };
}

const same = (a: DayRange, b: DayRange) => a.from === b.from && a.to === b.to;

/**
 * The draft once the applied value moved from `base` to `value` while the picker is open (e.g. a
 * period's days once the page learns the user's zone): an untouched draft follows it.
 */
export const followedDraft = (draft: DayRange, base: DayRange, value: DayRange): DayRange =>
  same(draft, base) ? value : draft;

/**
 * What "apply" does with the draft: nothing when it is the applied value (so a chosen period
 * stays), a reset when both ends are empty, else applies the days.
 */
export function applyOf(draft: DayRange, value: DayRange): "none" | "clear" | "apply" {
  if (same(draft, value)) return "none";
  return draft.from === "" && draft.to === "" ? "clear" : "apply";
}

/** The end a newly opened picker sets: the end, when only the start is chosen. */
export const firstEndOf = (range: DayRange): RangeEnd =>
  range.from !== "" && range.to === "" ? "to" : "from";

/** A calendar date as a local Date at midnight, as the calendar shows it; null if not a date. */
export function localDateOf(day: string): Date | null {
  const match = DAY.exec(day);
  if (match === null) return null;
  const [year, month, date] = match.slice(1).map(Number) as [number, number, number];
  const local = new Date(year, month - 1, date);
  // Date rolls an impossible day over (30 February → 2 March); such a day is not a date.
  return local.getMonth() === month - 1 && local.getDate() === date ? local : null;
}

const pad = (value: number) => String(value).padStart(2, "0");

/** The calendar date `YYYY-MM-DD` of a local Date. */
export const dayOf = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
