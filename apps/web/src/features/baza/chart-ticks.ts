/** An axis range and the round values it labels. */
export type AxisTicks = { domain: [number, number]; ticks: number[] };

/** The smallest step of 1, 2 or 5 times a power of ten, at least 1, that is at least `raw`. */
function roundStep(raw: number): number {
  if (!(raw > 1)) return 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  for (const factor of [1, 2, 5, 10]) {
    if (factor * power >= raw) return factor * power;
  }
  return 10 * power;
}

/** A step one notch up the 1, 2, 5 sequence. */
function nextStep(step: number): number {
  return roundStep(step + 1);
}

/**
 * Round ticks for the profit axis: whole steps of 1, 2, 5, 10, … units that cover every value
 * and break-even, at most `maxTicks` of them. Only the axis is rounded; the values are not.
 */
export function profitTicks(values: readonly number[], maxTicks: number): AxisTicks {
  // A loop, not Math.min(...values): a spread of a long curve can overflow the call stack.
  let min = 0;
  let max = 0;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  let step = roundStep((max - min) / Math.max(1, maxTicks - 1));
  for (;;) {
    const low = Math.floor(min / step);
    const high = Math.max(Math.ceil(max / step), low + 1);
    if (high - low + 1 <= maxTicks || step >= Number.MAX_SAFE_INTEGER) {
      const ticks = Array.from({ length: high - low + 1 }, (_, i) => (low + i) * step);
      return { domain: [low * step, high * step], ticks };
    }
    step = nextStep(step);
  }
}

/**
 * Round ticks for the bet-count axis: the first bet, then multiples of a step of 1, 2, 5, 10, …
 * up to the last bet, at most `maxTicks` of them.
 */
export function betTicks(bets: number, maxTicks: number): AxisTicks {
  const last = Math.max(1, bets);
  let step = roundStep((last - 1) / Math.max(1, maxTicks - 1));
  for (;;) {
    const ticks = [1];
    for (let tick = step; tick <= last; tick += step) {
      if (tick > 1) ticks.push(tick);
    }
    if (ticks.length <= maxTicks || step >= last) return { domain: [1, last], ticks };
    step = nextStep(step);
  }
}
