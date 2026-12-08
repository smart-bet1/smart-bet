import type { DisplaySign } from "@smart-bet/analytics";
import { type RateTone, Rate as RateView, type RateProps as RateViewProps } from "@smart-bet/ui";
import { useLocale, useTranslations } from "next-intl";
import {
  formatDateTimeWithZone,
  formatRate,
  formatSignedProfit,
  formatSignedRoi,
} from "../i18n/format.ts";

type RateCommon = {
  /** Settled bets or matches behind the value (docs/GLOSSARY.md, "Sample size"). */
  sampleSize: number;
  /** From server configuration (SMALL_SAMPLE_THRESHOLD); there is no default. */
  smallSampleThreshold: number;
  /** ISO 8601 instant with an offset: the moment the rate was computed for. */
  asOf: string;
  /** IANA zone the user sees, e.g. "Europe/Moscow"; its short name is shown next to `asOf`. */
  timeZone: string;
  className?: string | undefined;
};

/** What the sample counts. */
type SampleOf = "matches" | "bets";

// Values are decimal strings, never JS numbers (ADR-003, "Data"). `null` means not computed; an
// empty sample requires it.
export type RateProps = RateCommon &
  (
    | { kind: "units"; profitUnits: string | null; sample: SampleOf }
    | { kind: "roi"; roiFraction: string | null; sample: SampleOf }
    | { kind: "rate"; rateFraction: string | null; sample: SampleOf }
    | { kind: "matches" }
  );

const TONE: Record<DisplaySign, RateTone> = {
  positive: "positive",
  negative: "negative",
  zero: "neutral",
};

type Shown = { value: string; tone: RateTone };

/** The display props for a shown value: none for a count, an empty value for a missing one. */
function shownFields(shown: Shown | null | undefined) {
  if (shown === undefined) return {};
  if (shown === null) return { value: null };
  return { value: shown.value, tone: shown.tone };
}

function shownValue(props: RateProps): Shown | null | undefined {
  switch (props.kind) {
    case "units": {
      if (props.profitUnits === null) return null;
      const { text, sign } = formatSignedProfit(props.profitUnits);
      return { value: text, tone: TONE[sign] };
    }
    case "roi": {
      if (props.roiFraction === null) return null;
      const { text, sign } = formatSignedRoi(props.roiFraction);
      return { value: text, tone: TONE[sign] };
    }
    case "rate":
      if (props.rateFraction === null) return null;
      return { value: formatRate(props.rateFraction), tone: "neutral" };
    case "matches":
      return undefined;
  }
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
    const sample = t(`sample.${props.kind === "matches" ? "matches" : props.sample}`, {
      count: sampleSize,
    });
    const shown = shownValue(props);
    return {
      ...shownFields(shown),
      ...(props.kind === "matches" ? {} : { unit: t(`unit.${props.kind}`) }),
      sampleSize,
      smallSampleThreshold,
      labels: {
        sample,
        asOf: t("asOf", { dateTime: formatDateTimeWithZone(asOf, { locale, timeZone }) }),
        smallSample: t("smallSample"),
        smallSampleHint:
          shown === null && sampleSize === 0
            ? t("emptyHint")
            : t("smallSampleHint", { sample, threshold: smallSampleThreshold }),
        noValue: t("noValue"),
      },
      className,
    };
  };
}

/** A formatted rate with its sample size, `asOf` and small-sample flag. */
export function Rate(props: RateProps) {
  return <RateView {...useRateView()(props)} />;
}
