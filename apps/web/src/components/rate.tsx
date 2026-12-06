import { type RateTone, Rate as RateView, type RateProps as RateViewProps } from "@smart-bet/ui";
import { useLocale, useTranslations } from "next-intl";
import { formatDateTime, formatPercent, formatProfit } from "../i18n/format.ts";

type RateCommon = {
  /** Settled bets or matches behind the value (docs/GLOSSARY.md, "Sample size"). */
  sampleSize: number;
  /** From server configuration (SMALL_SAMPLE_THRESHOLD); there is no default. */
  smallSampleThreshold: number;
  /** ISO 8601 instant with an offset: the moment the rate was computed for. */
  asOf: string;
  /** IANA zone the user sees, e.g. "Europe/Moscow"; shown next to `asOf`. */
  timeZone: string;
  className?: string;
};

export type RateProps = RateCommon &
  (
    | {
        /** Stake units (flat profit) or percent (e.g. ROI already in percent). */
        unit: "units" | "percent";
        /** Decimal string in that unit, never a JS number (ADR-003, "Data"). */
        value: string;
        /** What the sample counts. */
        sample: "matches" | "bets";
      }
    | {
        /** A matches count: the sample size is the value. */
        unit: "matches";
        value?: never;
        sample?: never;
      }
  );

const FORMAT = { units: formatProfit, percent: formatPercent } as const;

// The sign decides the colour, read from the display string so a value that rounds to zero is
// neutral, as it is shown.
function toneOf(display: string): RateTone {
  if (display.startsWith("+")) return "positive";
  if (display.startsWith("-")) return "negative";
  return "neutral";
}

/**
 * Returns a function that turns rate data into the props of the `Rate` view: formatted value,
 * unit, tone and every label. For components that render several rates, such as summary cards.
 */
export function useRateView(): (props: RateProps) => RateViewProps {
  const t = useTranslations("Rate");
  const locale = useLocale();
  return (props) => {
    const { sampleSize, smallSampleThreshold, asOf, timeZone, className } = props;
    const sample = t(`sample.${props.sample ?? "matches"}`, { count: sampleSize });
    let shown: { value: string; unit: string; tone: RateTone } | undefined;
    if (props.unit !== "matches") {
      const value = FORMAT[props.unit](props.value);
      shown = { value, unit: t(`unit.${props.unit}`), tone: toneOf(value) };
    }
    return {
      ...shown,
      sampleSize,
      smallSampleThreshold,
      labels: {
        sample,
        asOf: t("asOf", { dateTime: formatDateTime(asOf, { locale, timeZone }), timeZone }),
        smallSample: t("smallSample"),
        smallSampleHint:
          sampleSize === 0
            ? t("emptyHint")
            : t("smallSampleHint", { sample, threshold: smallSampleThreshold }),
        noValue: t("noValue"),
      },
      ...(className === undefined ? {} : { className }),
    };
  };
}

/** A formatted rate with its sample size, `asOf` and small-sample flag. */
export function Rate(props: RateProps) {
  return <RateView {...useRateView()(props)} />;
}
