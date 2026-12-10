import { Decimal } from "decimal.js";
import { isSmallSample } from "../sample/small-sample.ts";
import { type Score, type Selection, type Settlement, settle } from "../settlement/settle.ts";

// Flat-stake results of an odds corridor (GLOSSARY, "Odds corridor", "Profit"): one stake unit on
// an outcome in every match of the corridor that has a price for it.

/** A settled match of the corridor: its regular-time score and the price of each outcome known. */
export type CorridorMatch<O extends string> = {
  id: string;
  kickoffAt: Date;
  score: Score;
  /** Exact decimal odds; a missing or null price means no bet on that outcome. */
  prices: Partial<Record<O, string | null>>;
};

/** One outcome's bets; profit values are exact decimal strings in stake units. */
export type OutcomeSummary = {
  bets: number;
  wins: number;
  losses: number;
  voids: number;
  profit: string;
  smallSample: boolean;
  /** Profit after each bet: `profit[k]` is the total after the bet on `matches[match[k]]`. */
  equityCurve: { match: number[]; profit: string[] };
};

export type CorridorSummary<O extends string> = {
  asOf: Date;
  /** Every match given, oldest kickoff first, then by ID. */
  matches: { id: string; kickoffAt: Date }[];
  outcomes: Record<O, OutcomeSummary>;
};

/** One stake unit's profit: odds − 1 on a win, −1 on a loss, 0 when the stake comes back. */
const betProfit = (settlement: Settlement, odds: Decimal): Decimal => {
  if (settlement === "win") return odds.minus(1);
  return settlement === "loss" ? new Decimal(-1) : new Decimal(0);
};

// IDs compare by code unit, not locale, so lowercase UUIDs sort as PostgreSQL sorts them.
const compareIds = (a: string, b: string): number => Number(a > b) - Number(a < b);

const byKickoffThenId = (a: CorridorMatch<string>, b: CorridorMatch<string>): number =>
  a.kickoffAt.getTime() - b.kickoffAt.getTime() || compareIds(a.id, b.id);

/**
 * Flat-stake results per outcome over the matches given, which must already be the corridor's
 * settled matches as of `asOf` (echoed back). Each outcome is the selection it settles as. A match
 * without a price for an outcome is not a bet on it. Small samples are flagged on the number of
 * bets, voids included, against `smallSampleThreshold` from configuration.
 *
 * Each bet is struck at the price given, which callers pass as the match's shown price. For a
 * settled match that is its last pre-match price, since every price's availableAt is at most the
 * kickoff (docs/adr/011-odds-collector-ingestion.md, "When a record counts as known"). Importing
 * in-play odds must revisit this.
 */
export function summarizeCorridor<O extends string>(input: {
  asOf: Date;
  outcomes: Record<O, Selection>;
  matches: readonly CorridorMatch<O>[];
  smallSampleThreshold: number;
}): CorridorSummary<O> {
  const matches = [...input.matches].sort(byKickoffThenId);
  const outcomes = {} as Record<O, OutcomeSummary>;
  for (const outcome of Object.keys(input.outcomes) as O[]) {
    const selection = input.outcomes[outcome];
    const summary: OutcomeSummary = {
      bets: 0,
      wins: 0,
      losses: 0,
      voids: 0,
      profit: "0",
      smallSample: true,
      equityCurve: { match: [], profit: [] },
    };
    let total = new Decimal(0);
    matches.forEach((match, index) => {
      const price = match.prices[outcome];
      if (price === undefined || price === null) return;
      const settlement = settle(selection, match.score);
      total = total.plus(betProfit(settlement, new Decimal(price)));
      summary.bets += 1;
      if (settlement === "win") summary.wins += 1;
      else if (settlement === "loss") summary.losses += 1;
      else summary.voids += 1;
      summary.equityCurve.match.push(index);
      summary.equityCurve.profit.push(total.toFixed());
    });
    summary.profit = total.toFixed();
    summary.smallSample = isSmallSample(summary.bets, input.smallSampleThreshold);
    outcomes[outcome] = summary;
  }
  return {
    asOf: input.asOf,
    matches: matches.map(({ id, kickoffAt }) => ({ id, kickoffAt })),
    outcomes,
  };
}
