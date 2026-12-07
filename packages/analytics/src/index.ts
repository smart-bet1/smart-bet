// Pure analytics: metric formulas, settlement and odds math, and display rounding rules for
// decimal values. No I/O (ADR-003, "Shape of the System" and "Data").
export { compareDecimal } from "./decimal/compare-decimal.ts";
export { displayOdds, displayProfit } from "./display/decimal-display.ts";
export {
  isOddsInPrefixRange,
  type OddsPrefixFilter,
  type OddsPrefixRange,
  parseOddsPrefix,
} from "./odds/odds-prefix.ts";
