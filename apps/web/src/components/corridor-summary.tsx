import { type RateCard, RateCardGrid } from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import { useRateView } from "./rate.tsx";

/** An outcome of the corridor's markets: 1X2, or a total with its line ("2.5"). */
export type CorridorOutcome =
  | { outcome: "home" | "draw" | "away" }
  | { outcome: "over" | "under"; line: string };

export type CorridorOutcomeResult = CorridorOutcome & {
  /** Flat profit in stake units, as a decimal string computed by the API; null if not computed. */
  flatProfit: string | null;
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
  className?: string | undefined;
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
  const outcomeCards = outcomes.map((result): RateCard => {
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
        kind: "units",
        profitUnits: result.flatProfit,
        sample: "matches",
        sampleSize: result.sampleSize,
      }),
    };
  });
  const matchesCard: RateCard = {
    id: "matches",
    title: t("matches"),
    rate: toView({ ...common, kind: "matches", sampleSize: matchesCount }),
  };
  return (
    <RateCardGrid label={t("label")} cards={[matchesCard, ...outcomeCards]} className={className} />
  );
}
