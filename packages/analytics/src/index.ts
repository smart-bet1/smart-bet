// Pure analytics: metric formulas, settlement and odds math, and display rounding rules for
// decimal values. No I/O (ADR-003, "Shape of the System" and "Data").
export {
  type CorridorMatch,
  type CorridorSummary,
  type OutcomeSummary,
  summarizeCorridor,
} from "./corridor/corridor-summary.ts";
export { compareDecimal } from "./decimal/compare-decimal.ts";
export {
  type DisplaySign,
  displayOdds,
  displayProfit,
  displayRate,
  type SignedDisplay,
  signedProfit,
  signedRoi,
} from "./display/decimal-display.ts";
export {
  isOddsInPrefixRange,
  type OddsPrefixFilter,
  type OddsPrefixRange,
  parseOddsPrefix,
} from "./odds/odds-prefix.ts";
export { isSmallSample } from "./sample/small-sample.ts";
export { type Score, type Selection, type Settlement, settle } from "./settlement/settle.ts";
