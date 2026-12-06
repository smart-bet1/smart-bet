// Pure analytics: metric formulas, settlement and odds math, and display rounding rules for
// decimal values. No I/O (ADR-003, "Shape of the System" and "Data").
export {
  type DisplaySign,
  displayOdds,
  displayProfit,
  displayRate,
  type SignedDisplay,
  signedProfit,
  signedRoi,
} from "./display/decimal-display.ts";
export { isSmallSample } from "./sample/small-sample.ts";
