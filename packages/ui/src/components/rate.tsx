import { cn } from "../lib/utils.ts";

export type RateTone = "positive" | "negative" | "neutral";

export type RateLabels = {
  /** The sample as text, e.g. "142 матча". Shown under the value, or as the value itself. */
  sample: string;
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
  /** Green or red by sign. */
  tone?: RateTone | undefined;
  /** Settled bets or matches behind the value (docs/GLOSSARY.md, "Sample size"). Required. */
  sampleSize: number;
  labels: RateLabels;
  className?: string | undefined;
};

const TONE_CLASS: Record<RateTone, string> = {
  positive: "text-positive",
  negative: "text-negative",
  neutral: "text-foreground",
};

/**
 * A rate with its sample size: no screen can show one without the other. A value that was not
 * computed shows a placeholder; an empty sample cannot have a value. Throws if it has one, or if
 * the sample size is not a non-negative integer.
 */
export function Rate({ value, unit, tone = "neutral", sampleSize, labels, className }: RateProps) {
  if (!Number.isSafeInteger(sampleSize) || sampleSize < 0) {
    throw new RangeError(`Sample size must be a non-negative integer, got ${sampleSize}`);
  }
  if (sampleSize === 0 && typeof value === "string") {
    throw new RangeError("A rate over an empty sample has no value: pass null");
  }
  const isCount = value === undefined;
  const noValue = value === null;
  const shown = isCount ? labels.sample : (value ?? labels.noValue);
  return (
    <div
      data-slot="rate"
      data-no-value={noValue || undefined}
      className={cn("flex flex-col gap-0.5", className)}
    >
      <span
        data-slot="rate-value"
        className={cn(
          "whitespace-nowrap font-semibold text-xl tabular-nums",
          TONE_CLASS[isCount || noValue ? "neutral" : tone],
        )}
      >
        {shown}
        {!isCount && !noValue && unit !== undefined && (
          <span className="ml-1 font-normal text-sm">{unit}</span>
        )}
      </span>
      {!isCount && (
        <span data-slot="rate-sample" className="text-muted-foreground text-xs">
          {labels.sample}
        </span>
      )}
    </div>
  );
}
