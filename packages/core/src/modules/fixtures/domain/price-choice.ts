import { SOURCE_ORDER } from "./availability.ts";

// Which price a match shows (docs/adr/011-odds-collector-ingestion.md, "Which price a match
// shows"): among prices for one market, line and outcome, the latest availableAt wins; on a tie,
// SOURCE_ORDER decides, then the latest receivedAt.

export type PriceCandidate = { availableAt: Date; source: string; receivedAt: Date };

/** One fixture's market, line and outcome: the prices that compete with each other. */
export type PriceKey = { fixtureId: string; market: string; line: string; outcome: string };

function sourceRank(source: string): number {
  const rank = (SOURCE_ORDER as readonly string[]).indexOf(source);
  // An unranked source would make the choice depend on row order, so it fails loudly instead.
  if (rank === -1) throw new Error(`Source "${source}" has no place in SOURCE_ORDER`);
  return rank;
}

/** Negative when `a` is shown over `b`, positive when `b` is, zero on a full tie. */
export function comparePrices(a: PriceCandidate, b: PriceCandidate): number {
  return (
    b.availableAt.getTime() - a.availableAt.getTime() ||
    sourceRank(a.source) - sourceRank(b.source) ||
    b.receivedAt.getTime() - a.receivedAt.getTime()
  );
}

/** The price shown among competing ones; on a full tie, the first given. */
export function choosePrice<T extends PriceCandidate>(prices: readonly T[]): T | undefined {
  let chosen: T | undefined;
  for (const price of prices) if (!chosen || comparePrices(price, chosen) < 0) chosen = price;
  return chosen;
}

/** The price shown for each fixture, market, line and outcome present, in first-seen order. */
export function chooseShownPrices<T extends PriceCandidate & PriceKey>(prices: readonly T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const price of prices) {
    const key = JSON.stringify([price.fixtureId, price.market, price.line, price.outcome]);
    const group = groups.get(key);
    if (group) group.push(price);
    else groups.set(key, [price]);
  }
  return [...groups.values()].flatMap((group) => choosePrice(group) ?? []);
}
