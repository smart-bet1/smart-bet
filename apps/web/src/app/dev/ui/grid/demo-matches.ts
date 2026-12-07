// Made-up matches for the /dev/ui/grid showcase: deterministic, so server and client render the
// same rows. Odds are built as strings from integer cents, never from JS floats.

export const LEAGUES = ["eng", "esp", "ger", "ita", "fra", "rus"] as const;
export type League = (typeof LEAGUES)[number];

export const ODDS_COLUMNS = [
  "win1",
  "draw",
  "win2",
  "win1OrDraw",
  "win1Or2",
  "drawOrWin2",
  "over25",
  "under25",
  "bttsYes",
  "bttsNo",
] as const;
export type OddsColumn = (typeof ODDS_COLUMNS)[number];

export type DemoMatch = {
  id: string;
  /** Calendar date, YYYY-MM-DD. */
  date: string;
  league: League;
  home: number;
  away: number;
  homeGoals: number;
  awayGoals: number;
  odds: Record<OddsColumn, string>;
  /** Markets that won, to show the win cell style; showcase data, not settlement rules. */
  won: ReadonlySet<OddsColumn>;
};

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    // The high bits of this generator are the random ones.
    return state >>> 16;
  };
}

/** Odds from an integer count of 1/10^decimals, e.g. odds(215, 2) = "2.15". */
function odds(units: number, decimals = 2): string {
  const scale = 10 ** decimals;
  return `${Math.floor(units / scale)}.${String(units % scale).padStart(decimals, "0")}`;
}

// Odds that test column widths: four decimals, as providers may send, and long shots above 100.
const FOUR_DECIMALS_EVERY = 25;
const LONG_SHOT_EVERY = 40;

export function demoMatches(count: number, seed = 7): DemoMatch[] {
  const next = random(seed);
  const pick = (from: number, to: number) => from + (next() % (to - from + 1));
  const start = Date.UTC(2026, 0, 1);
  return Array.from({ length: count }, (_, index) => {
    const odd = () => odds(pick(105, 650));
    const home = pick(1, 40);
    const homeGoals = pick(0, 4);
    const awayGoals = pick(0, 3);
    return {
      id: String(index + 1),
      date: new Date(start + pick(0, 330) * 86_400_000).toISOString().slice(0, 10),
      league: LEAGUES[pick(0, LEAGUES.length - 1)] ?? "eng",
      home,
      away: ((home + pick(1, 39) - 1) % 40) + 1,
      homeGoals,
      awayGoals,
      odds: {
        ...(Object.fromEntries(ODDS_COLUMNS.map((column) => [column, odd()])) as Record<
          OddsColumn,
          string
        >),
        ...(index % FOUR_DECIMALS_EVERY === 3 ? { win1: odds(pick(10_500, 65_000), 4) } : {}),
        ...(index % LONG_SHOT_EVERY === 7 ? { draw: odds(pick(10_000, 99_999)) } : {}),
      },
      won: wonColumns(homeGoals, awayGoals),
    };
  });
}

function wonColumns(h: number, a: number): ReadonlySet<OddsColumn> {
  const won: OddsColumn[] = [];
  if (h > a) won.push("win1", "win1OrDraw", "win1Or2");
  if (h === a) won.push("draw", "win1OrDraw", "drawOrWin2");
  if (h < a) won.push("win2", "win1Or2", "drawOrWin2");
  won.push(h + a > 2 ? "over25" : "under25");
  won.push(h > 0 && a > 0 ? "bttsYes" : "bttsNo");
  return new Set(won);
}
