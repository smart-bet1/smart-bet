import { Decimal } from "decimal.js";

// How a pre-match selection settles on a match's regular-time score (GLOSSARY, "Settlement"): a
// win, a loss, or void, when the stake comes back. Lines that split a stake (quarter lines such as
// 2.25) are refused, since a half win or half loss is neither of the three.

/** Regular time only: no extra time or penalties. */
export type Score = { homeGoals: number; awayGoals: number };

export type Settlement = "win" | "loss" | "void";

/** One outcome of a market, with its line where the market has one. */
export type Selection =
  | { market: "1x2"; outcome: "home" | "draw" | "away" }
  | { market: "totals"; line: string; outcome: "over" | "under" }
  | { market: "btts"; outcome: "yes" | "no" }
  | { market: "double_chance"; outcome: "home_or_draw" | "away_or_draw" }
  | { market: "asian_handicap"; line: string; outcome: "home" | "away" };

const LINE = /^-?\d+(\.\d+)?$/;

const winsIf = (won: boolean): Settlement => (won ? "win" : "loss");

function totalsLine(line: string): Decimal {
  // Only whole and half lines: a whole line can land exactly, and then it is void.
  if (!LINE.test(line) || new Decimal(line).lt(0) || !new Decimal(line).mod("0.5").isZero())
    throw new RangeError(`Unsupported totals line "${line}"`);
  return new Decimal(line);
}

function checkScore({ homeGoals, awayGoals }: Score): void {
  for (const goals of [homeGoals, awayGoals])
    if (!Number.isSafeInteger(goals) || goals < 0)
      throw new RangeError(`Goals must be a non-negative integer, got ${goals}`);
}

/** Which 1x2 outcome the score is. */
function fullTime({ homeGoals, awayGoals }: Score): "home" | "draw" | "away" {
  if (homeGoals === awayGoals) return "draw";
  return homeGoals > awayGoals ? "home" : "away";
}

type Settle<M extends Selection["market"]> = (
  selection: Extract<Selection, { market: M }>,
  score: Score,
) => Settlement;

const byMarket: { [M in Selection["market"]]: Settle<M> } = {
  "1x2": (selection, score) => winsIf(selection.outcome === fullTime(score)),
  totals: (selection, { homeGoals, awayGoals }) => {
    const side = new Decimal(homeGoals + awayGoals).cmp(totalsLine(selection.line));
    if (side === 0) return "void";
    return winsIf(side > 0 === (selection.outcome === "over"));
  },
  btts: (selection, { homeGoals, awayGoals }) =>
    winsIf((homeGoals > 0 && awayGoals > 0) === (selection.outcome === "yes")),
  double_chance: (selection, score) =>
    winsIf(fullTime(score) !== (selection.outcome === "home_or_draw" ? "away" : "home")),
  asian_handicap: (selection, score) => {
    // Other lines need a sign convention for the side they apply to; none is defined yet.
    if (!LINE.test(selection.line) || !new Decimal(selection.line).isZero())
      throw new RangeError(`Unsupported asian handicap line "${selection.line}"`);
    const winner = fullTime(score);
    return winner === "draw" ? "void" : winsIf(winner === selection.outcome);
  },
};

/**
 * How the selection settles on the score. Totals: over wins above the line, under below it, and a
 * total equal to the line is void. Asian handicap 0 (any zero form, "0.0" or "-0"): the winner's
 * side wins, a draw is void. Throws on a score that is not two non-negative integers and on a line
 * not listed here.
 */
export function settle(selection: Selection, score: Score): Settlement {
  checkScore(score);
  return (byMarket[selection.market] as Settle<Selection["market"]>)(selection, score);
}
