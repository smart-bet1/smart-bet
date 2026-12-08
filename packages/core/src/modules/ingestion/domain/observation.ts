export type CaptureKind = "archive" | "refresh";

export type Quote = {
  market:
    | "1x2"
    | "totals"
    | "btts"
    | "double_chance"
    | "asian_handicap"
    | "handicap"
    | "half_time_full_time"
    | "correct_score"
    | "exact_goals"
    | "first_team_to_score"
    | "goals_odd_even"
    | "first_half_1x2"
    | "first_half_correct_score"
    | "first_half_totals"
    | "first_half_goals_odd_even"
    | "first_half_exact_goals"
    | "first_half_first_team_to_score"
    | "first_half_btts";
  line: string;
  selection: string;
  price: string;
};

export type FixtureObservation = {
  externalId: string;
  sourceUrl: string;
  competition: string;
  fixtureDate: string;
  kickoffAt: Date | null;
  homeTeam: string;
  awayTeam: string;
  score: { home: number; away: number } | null;
  bookmaker?: string;
  quotePhase?: "closing";
  quotes: Quote[];
};

export const day = (date: Date): string => date.toISOString().slice(0, 10);

export function dayOffset(date: string, offset: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + offset);
  return day(value);
}

export function archiveDates(end: string): string[] {
  const start = new Date(`${end}T00:00:00Z`);
  const month = start.getUTCMonth();
  start.setUTCFullYear(start.getUTCFullYear() - 1);
  if (start.getUTCMonth() !== month) start.setUTCDate(0);
  const dates: string[] = [];
  for (let date = day(start); date < end; date = dayOffset(date, 1)) dates.push(date);
  return dates;
}
