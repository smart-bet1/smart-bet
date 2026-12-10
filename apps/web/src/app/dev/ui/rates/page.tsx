import { ThemeToggle } from "@smart-bet/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import {
  type CorridorOutcomeResult,
  CorridorSummary,
} from "../../../../components/corridor-summary.tsx";
import { HistoryNote } from "../../../../components/history-note.tsx";
import { Rate, type RateProps } from "../../../../components/rate.tsx";
import { webConfig } from "../../../../config.ts";

// Development-only showcase of Rate, CorridorSummary and HistoryNote in both themes.

// Demo values, labelled as such on the page. In the product the threshold comes from the
// server's SMALL_SAMPLE_THRESHOLD and the time zone from the user.
const DEMO_THRESHOLD = 30;
const DEMO_TIME_ZONE = "Europe/Moscow";
const DEMO_AS_OF = "2026-12-07T12:30:00Z";

type CaseKey =
  | "belowThreshold"
  | "atThreshold"
  | "empty"
  | "negative"
  | "large"
  | "roi"
  | "roiSmall"
  | "hitRate"
  | "matches"
  | "matchesEmpty";

const common = {
  smallSampleThreshold: DEMO_THRESHOLD,
  asOf: DEMO_AS_OF,
  timeZone: DEMO_TIME_ZONE,
};

const units = { ...common, kind: "units", sample: "matches" } as const;

const CASES: [CaseKey, RateProps][] = [
  ["belowThreshold", { ...units, profitUnits: "12.4", sampleSize: DEMO_THRESHOLD - 1 }],
  ["atThreshold", { ...units, profitUnits: "12.4", sampleSize: DEMO_THRESHOLD }],
  ["empty", { ...units, profitUnits: null, sampleSize: 0 }],
  ["negative", { ...units, profitUnits: "-7.255", sampleSize: 142 }],
  ["large", { ...units, profitUnits: "1234.5", sampleSize: 4821 }],
  ["roi", { ...common, kind: "roi", roiFraction: "0.0412", sample: "bets", sampleSize: 1234 }],
  ["roiSmall", { ...common, kind: "roi", roiFraction: "-0.025", sample: "bets", sampleSize: 21 }],
  ["hitRate", { ...common, kind: "rate", rateFraction: "0.45", sample: "bets", sampleSize: 1234 }],
  ["matches", { ...common, kind: "matches", sampleSize: 142 }],
  ["matchesEmpty", { ...common, kind: "matches", sampleSize: 0 }],
];

type DemoOutcome = Omit<CorridorOutcomeResult, "title"> & {
  id: "home" | "draw" | "away" | "over2_5" | "under2_5";
};

const OUTCOMES: DemoOutcome[] = [
  { id: "home", flatProfit: "12.4", bets: 142 },
  { id: "draw", flatProfit: "-8.15", bets: 142 },
  { id: "away", flatProfit: "-3", bets: 142 },
  { id: "over2_5", flatProfit: "0.004", bets: 138 },
  { id: "under2_5", flatProfit: "-2.31", bets: 138 },
];

const SMALL_OUTCOMES: DemoOutcome[] = [
  { id: "home", flatProfit: "3.2", bets: 12 },
  { id: "draw", flatProfit: "-1.5", bets: 12 },
  { id: "away", flatProfit: "-4.7", bets: 12 },
];

async function ThemePanel({ theme, title }: { theme: "light" | "dark"; title: string }) {
  const t = await getTranslations("DevUiRatesPage");
  const tColumns = await getTranslations("Baza.columns");
  const titled = (outcomes: DemoOutcome[]) =>
    outcomes.map((outcome) => ({ ...outcome, title: tColumns(outcome.id) }));
  return (
    <section
      className={`${theme} flex flex-col gap-6 rounded-lg border border-border bg-background p-4 text-foreground`}
    >
      <h2 className="font-semibold text-lg">{title}</h2>

      <h3 className="font-medium">{t("rates")}</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {CASES.map(([key, props]) => (
          <div key={key} className="flex flex-col gap-1 rounded-md border border-border p-3">
            <span className="text-muted-foreground text-xs">{t(`cases.${key}`)}</span>
            <Rate {...props} />
          </div>
        ))}
      </div>

      <h3 className="font-medium">{t("corridor")}</h3>
      <CorridorSummary matchesCount={142} outcomes={titled(OUTCOMES)} {...common} />
      <CorridorSummary matchesCount={12} outcomes={titled(SMALL_OUTCOMES)} {...common} />

      <h3 className="font-medium">{t("history")}</h3>
      <HistoryNote />
    </section>
  );
}

export default async function DevUiRatesPage() {
  // Read config per request: at build time NODE_ENV is production and API_URL may be unset.
  await connection();
  if (!webConfig().isDevelopment) notFound();
  const t = await getTranslations("DevUiRatesPage");
  const tUi = await getTranslations("DevUiPage");

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Link href="/dev/ui" className="text-primary text-sm underline-offset-4 hover:underline">
            {t("back")}
          </Link>
          <h1 className="font-semibold text-2xl">{t("title")}</h1>
          <p className="text-muted-foreground text-sm">
            {t("demoThreshold", { threshold: DEMO_THRESHOLD })}{" "}
            {t("demoTimeZone", { timeZone: DEMO_TIME_ZONE })}
          </p>
        </div>
        <ThemeToggle
          label={tUi("themeLabel")}
          optionLabels={{
            system: tUi("themes.system"),
            light: tUi("themes.light"),
            dark: tUi("themes.dark"),
          }}
        />
      </header>
      <div className="grid gap-6 lg:grid-cols-2">
        <ThemePanel theme="light" title={t("light")} />
        <ThemePanel theme="dark" title={t("dark")} />
      </div>
    </main>
  );
}
