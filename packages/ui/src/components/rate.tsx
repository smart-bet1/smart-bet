import { isSmallSample } from "@smart-bet/analytics";
import { cn } from "../lib/utils.ts";
import { SmallSampleFlag } from "./small-sample-flag.tsx";

export type RateTone = "positive" | "negative" | "neutral";

export type RateLabels = {
  /** The sample as text, e.g. "142 матча". Shown under the value, or as the value itself. */
  sample: string;
  /** When the rate was computed, with its time zone, e.g. "на 07.12.2026, 15:30 (Europe/Moscow)". */
  asOf: string;
  /** Accessible name of the small-sample flag. */
  smallSample: string;
  /** Why this sample is flagged: shown in the flag's tooltip. */
  smallSampleHint: string;
  /** Shown instead of a value that was not computed, e.g. "—". */
  noValue: string;
};

export type RateProps = {
  /**
   * The value, already formatted for display ("+12.40"). `null` when it was not computed, which
   * an empty sample requires. Omit it when the rate is the sample size itself (a matches count):
   * the sample label is then the value.
   */
  value?: string | null | undefined;
  /** Unit shown after the value, e.g. "ед." or "%". */
  unit?: string | undefined;
  /** Green or red by sign. A small sample overrides it with the muted tone. */
  tone?: RateTone | undefined;
  /** Settled bets or matches behind the value (docs/GLOSSARY.md, "Sample size"). Required. */
  sampleSize: number;
  /** Below this sample size the value is flagged; from server configuration, never a literal. */
  smallSampleThreshold: number;
  labels: RateLabels;
  className?: string | undefined;
};

const TONE_CLASS: Record<RateTone, string> = {
  positive: "text-positive",
  negative: "text-negative",
  neutral: "text-foreground",
};

/**
 * A rate with its sample size and `asOf` time: no screen can show one without the others. A
 * sample below the threshold mutes the value and adds a warning flag. A value that was not
 * computed shows a placeholder; an empty sample cannot have a value. Throws if it has one.
 */
export function Rate({
  value,
  unit,
  tone = "neutral",
  sampleSize,
  smallSampleThreshold,
  labels,
  className,
}: RateProps) {
  const small = isSmallSample(sampleSize, smallSampleThreshold);
  if (sampleSize === 0 && typeof value === "string") {
    throw new RangeError("A rate over an empty sample has no value: pass null");
  }
  const isCount = value === undefined;
  const noValue = value === null;
  const shown = isCount ? labels.sample : (value ?? labels.noValue);
  return (
    <div
      data-slot="rate"
      data-small-sample={small || undefined}
      data-no-value={noValue || undefined}
      className={cn("flex flex-col gap-0.5", className)}
    >
      <div className="flex items-center gap-1">
        <span
          data-slot="rate-value"
          className={cn(
            "whitespace-nowrap font-semibold text-xl tabular-nums",
            small ? "text-muted-foreground" : TONE_CLASS[isCount || noValue ? "neutral" : tone],
          )}
        >
          {shown}
          {!isCount && !noValue && unit !== undefined && (
            <span className="ml-1 font-normal text-sm">{unit}</span>
          )}
        </span>
        {small && <SmallSampleFlag label={labels.smallSample} hint={labels.smallSampleHint} />}
      </div>
      {!isCount && (
        <span data-slot="rate-sample" className="text-muted-foreground text-xs">
          {labels.sample}
        </span>
      )}
      <span data-slot="rate-as-of" className="text-muted-foreground text-xs">
        {labels.asOf}
      </span>
    </div>
  );
}
