import { type CorridorSummaryCard, CorridorSummary as CorridorSummaryView } from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import { useRateView } from "./rate.tsx";

/** An outcome of the corridor's markets: 1X2, or a total with its line ("2.5"). */
export type CorridorOutcome =
  | { outcome: "home" | "draw" | "away" }
  | { outcome: "over" | "under"; line: string };

export type CorridorOutcomeResult = CorridorOutcome & {
  /** Flat profit in stake units, as a decimal string computed by the API. */
  flatProfit: string;
  /** Matches behind this outcome's profit. */
  sampleSize: number;
};

export type CorridorSummaryProps = {
  matchesCount: number;
  outcomes: readonly CorridorOutcomeResult[];
  smallSampleThreshold: number;
  /** ISO 8601 instant with an offset. */
  asOf: string;
  /** IANA zone the user sees. */
  timeZone: string;
  className?: string;
};

/** Corridor summary cards: the matches count, then flat profit per outcome. */
export function CorridorSummary({
  matchesCount,
  outcomes,
  smallSampleThreshold,
  asOf,
  timeZone,
  className,
}: CorridorSummaryProps) {
  const t = useTranslations("CorridorSummary");
  const toView = useRateView();
  const common = { smallSampleThreshold, asOf, timeZone };
  const outcomeCards = outcomes.map((result): CorridorSummaryCard => {
    const id = "line" in result ? `${result.outcome}-${result.line}` : result.outcome;
    const title =
      "line" in result
        ? t(`outcomes.${result.outcome}`, { line: result.line })
        : t(`outcomes.${result.outcome}`);
    return {
      id,
      title,
      rate: toView({
        ...common,
        unit: "units",
        value: result.flatProfit,
        sample: "matches",
        sampleSize: result.sampleSize,
      }),
    };
  });
  return (
    <CorridorSummaryView
      label={t("label")}
      matches={{
        id: "matches",
        title: t("matches"),
        rate: toView({ ...common, unit: "matches", sampleSize: matchesCount }),
      }}
      outcomes={outcomeCards}
      {...(className === undefined ? {} : { className })}
    />
  );
}
