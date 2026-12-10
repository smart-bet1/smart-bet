import { type RateCard, RateCardGrid } from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import { useRateView } from "./rate.tsx";

/** One outcome's flat-stake result: a stake unit on it in every match with a price. */
export type CorridorOutcomeResult = {
  /** Stable key, e.g. the grid column "over2_5". */
  id: string;
  /** Card caption, e.g. "ТБ 2.5". */
  title: string;
  /** Flat profit in stake units, as a decimal string computed by the API; null if not computed. */
  flatProfit: string | null;
  /** Bets behind this outcome's profit: matches with a price for it, voids included. */
  bets: number;
};

export type CorridorSummaryProps = {
  matchesCount: number;
  outcomes: readonly CorridorOutcomeResult[];
  smallSampleThreshold: number;
  /** ISO 8601 instant with an offset. */
  asOf: string;
  /** IANA zone the user sees. */
  timeZone: string;
  /** The cards' accessible name when they sum another search than a corridor, e.g. twins. */
  label?: string | undefined;
  className?: string | undefined;
};

/** Corridor summary cards: the matches count, then flat profit per outcome. */
export function CorridorSummary({
  matchesCount,
  outcomes,
  smallSampleThreshold,
  asOf,
  timeZone,
  label,
  className,
}: CorridorSummaryProps) {
  const t = useTranslations("CorridorSummary");
  const toView = useRateView();
  const common = { smallSampleThreshold, asOf, timeZone };
  const outcomeCards = outcomes.map(
    (result): RateCard => ({
      id: result.id,
      title: result.title,
      rate: toView({
        ...common,
        kind: "units",
        profitUnits: result.flatProfit,
        sample: "bets",
        sampleSize: result.bets,
      }),
    }),
  );
  const matchesCard: RateCard = {
    id: "matches",
    title: t("matches"),
    rate: toView({ ...common, kind: "matches", sampleSize: matchesCount }),
  };
  return (
    <RateCardGrid
      label={label ?? t("label")}
      cards={[matchesCard, ...outcomeCards]}
      className={className}
    />
  );
}
