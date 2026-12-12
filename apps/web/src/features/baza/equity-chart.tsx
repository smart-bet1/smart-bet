"use client";

import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  NativeSelect,
  NativeSelectOption,
} from "@smart-bet/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useMemo, useTransition } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
import { formatDateTime, formatProfit, formatSignedProfit } from "../../i18n/format.ts";
import { betTicks, profitTicks } from "./chart-ticks.ts";
import { type BazaSearch, bazaHref, CHART_KEY, type EquityPoint } from "./view.ts";

/** Picks the outcome whose equity curve is drawn; the choice is the page's URL. */
export function ChartOutcomeSelect({
  value,
  options,
  search,
}: {
  value: string;
  options: readonly { value: string; label: string }[];
  search: BazaSearch;
}) {
  const t = useTranslations("Baza.summary");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const id = useId();
  return (
    <div className="flex items-center gap-2 text-sm">
      <label htmlFor={id} className="text-muted-foreground">
        {t("chartOutcome")}
      </label>
      <NativeSelect
        id={id}
        value={value}
        aria-busy={pending || undefined}
        onChange={(event) => {
          const href = bazaHref({ ...search, [CHART_KEY]: event.target.value });
          startTransition(() => router.replace(href, { scroll: false }));
        }}
      >
        {options.map((option) => (
          <NativeSelectOption key={option.value} value={option.value}>
            {option.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}

type Drawn = EquityPoint & { y: number };

/** At most this many labels per axis, so they stay apart from a few bets to thousands. */
const MAX_TICKS = 6;

/** The running flat-stake profit after each bet, oldest kickoff first. */
export function EquityChart({
  points,
  label,
  timeZone,
}: {
  points: readonly EquityPoint[];
  label: string;
  /** IANA zone the kickoffs are shown in, as the grid shows them. */
  timeZone: string;
}) {
  const t = useTranslations("Baza.summary");
  const tRate = useTranslations("Rate");
  const config = useMemo(
    (): ChartConfig => ({ y: { label: t("profitAfter"), color: "var(--primary)" } }),
    [t],
  );
  // Only for drawing: Recharts places points by JS numbers. The tooltip shows the API's decimal
  // string; only the axis scale and its tick labels are computed from these numbers.
  const data = useMemo(
    (): Drawn[] => points.map((point) => ({ ...point, y: Number(point.profit) })),
    [points],
  );
  const xAxis = useMemo(() => betTicks(data.length, MAX_TICKS), [data]);
  const yAxis = useMemo(
    () =>
      profitTicks(
        data.map((point) => point.y),
        MAX_TICKS,
      ),
    [data],
  );
  return (
    <figure aria-label={label} className="m-0">
      <ChartContainer config={config} className="aspect-auto h-64 w-full">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="bet"
            type="number"
            domain={xAxis.domain}
            ticks={xAxis.ticks}
            interval="preserveStart"
            tickLine={false}
            axisLine={false}
            minTickGap={24}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width="auto"
            // Round steps that always include break-even, so a curve that never crosses it still
            // reads against it. The domain covers every value: nothing is clipped.
            domain={yAxis.domain}
            ticks={yAxis.ticks}
            tickFormatter={(value: number) => formatProfit(value.toFixed(2))}
          />
          <ReferenceLine y={0} strokeDasharray="4 4" />
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) => {
                  const point = payload[0]?.payload as Drawn | undefined;
                  if (point === undefined) return null;
                  return `${t("bet", { bet: point.bet })} · ${formatDateTime(point.kickoffAt, { locale: "ru", timeZone })}`;
                }}
                formatter={(_, item) => {
                  const point = item.payload as Drawn;
                  return `${formatSignedProfit(point.profit).text} ${tRate("unit.units")}`;
                }}
              />
            }
          />
          <Line
            dataKey="y"
            type="linear"
            stroke="var(--color-y)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ChartContainer>
    </figure>
  );
}
