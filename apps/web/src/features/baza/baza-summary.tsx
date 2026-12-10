import { FormMessage } from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import { CorridorSummary } from "../../components/corridor-summary.tsx";
import { HistoryNote } from "../../components/history-note.tsx";
import { Rate } from "../../components/rate.tsx";
import type { SummaryResult } from "./api.ts";
import { ChartOutcomeSelect, EquityChart } from "./equity-chart.tsx";
import { type BazaSearch, chartOutcomeOf, equityPointsOf, modeOf, summaryCardsOf } from "./view.ts";

/**
 * The summary above the grid: every match the grid's filters match, not one page, in the search's
 * mode (corridor or twins), with the equity curve of the outcome the URL names. Its failure is
 * its own: the grid still shows.
 */
export function BazaSummary({
  result,
  search,
  timeZone,
}: {
  result: SummaryResult;
  search: BazaSearch;
  /** IANA zone the user sees, as the grid shows kickoffs in. */
  timeZone: string;
}) {
  const t = useTranslations("Baza");
  if (!result.ok)
    return <FormMessage tone="error">{t(`summary.errors.${result.error}`)}</FormMessage>;
  const { summary } = result;
  const common = {
    smallSampleThreshold: summary.smallSampleThreshold,
    asOf: summary.asOf,
    timeZone,
  };
  const cards = summaryCardsOf(summary);
  const outcome = chartOutcomeOf(search);
  const chosen = cards.find((card) => card.column === outcome);
  const outcomeName = t(`columns.${outcome}`);
  const points = equityPointsOf(summary, outcome);
  return (
    <div className="flex flex-col gap-4">
      <CorridorSummary
        {...common}
        matchesCount={summary.matchCount}
        label={modeOf(search) === "twins" ? t("summary.twinsLabel") : undefined}
        outcomes={cards.map((card) => ({
          id: card.column,
          title: t(`columns.${card.column}`),
          flatProfit: card.profit,
          bets: card.bets,
        }))}
      />
      <section
        aria-label={t("summary.chartTitle", { outcome: outcomeName })}
        data-testid="equity-curve"
        className="flex flex-col gap-3 rounded-md border border-border bg-card p-3 text-card-foreground"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="font-medium">{t("summary.chartTitle", { outcome: outcomeName })}</h2>
            {chosen && (
              <Rate
                {...common}
                kind="units"
                profitUnits={chosen.profit}
                sample="bets"
                sampleSize={chosen.bets}
              />
            )}
          </div>
          <ChartOutcomeSelect
            value={outcome}
            search={search}
            options={cards.map((card) => ({
              value: card.column,
              label: t(`columns.${card.column}`),
            }))}
          />
        </div>
        {points === null && (
          <FormMessage tone="error">{t("summary.errors.unexpected")}</FormMessage>
        )}
        {points?.length === 0 && (
          <p className="text-muted-foreground text-sm">{t("summary.noBets")}</p>
        )}
        {points && points.length > 0 && (
          <EquityChart
            points={points}
            timeZone={timeZone}
            label={t("summary.chartLabel", { outcome: outcomeName })}
          />
        )}
        <HistoryNote />
      </section>
    </div>
  );
}
