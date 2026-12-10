"use client";

import {
  type ComponentProps,
  type CSSProperties,
  createContext,
  type ReactNode,
  useContext,
  useId,
} from "react";
import * as RechartsPrimitive from "recharts";
import { cn } from "../lib/utils.ts";

// shadcn/ui Chart (CLI 4, `add chart --view`), trimmed to what the apps use: the container, its
// series colours and the tooltip. Colours are token references, which switch with the theme, so
// one rule serves both themes. The CLI's selectors that match Recharts' default stroke colours by
// value now restyle those elements unconditionally with token utilities.

const INITIAL_DIMENSION = { width: 320, height: 200 } as const;

/** Each series by its data key: its label and a colour, e.g. "var(--primary)". */
export type ChartConfig = Record<string, { label?: ReactNode; color?: string }>;

const ChartContext = createContext<{ config: ChartConfig } | null>(null);

function useChart() {
  const context = useContext(ChartContext);
  if (!context) throw new Error("useChart must be used within a <ChartContainer />");
  return context;
}

/** Sizes a Recharts chart to its box and sets `--color-<key>` for every series in `config`. */
export function ChartContainer({
  className,
  children,
  config,
  ...props
}: Omit<ComponentProps<"div">, "id"> & {
  config: ChartConfig;
  children: ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>["children"];
}) {
  const chartId = `chart-${useId()}`;
  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-slot="chart"
        data-chart={chartId}
        className={cn(
          "flex aspect-video justify-center text-xs [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line]:stroke-border/50 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-layer]:outline-hidden [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted [&_.recharts-reference-line_line]:stroke-border [&_.recharts-surface]:outline-hidden",
          className,
        )}
        {...props}
      >
        <ChartStyle id={chartId} config={config} />
        <RechartsPrimitive.ResponsiveContainer initialDimension={INITIAL_DIMENSION}>
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  );
}

/** The `--color-<key>` variables of one chart; nothing when no series has a colour. */
export function ChartStyle({ id, config }: { id: string; config: ChartConfig }) {
  const variables = Object.entries(config)
    .filter(([, item]) => item.color)
    .map(([key, item]) => `  --color-${key}: ${item.color};`);
  if (variables.length === 0) return null;
  // Quoted: useId's characters are not all valid in a bare attribute selector.
  const css = `[data-chart=${JSON.stringify(id)}] {\n${variables.join("\n")}\n}`;
  return <style>{css}</style>;
}

export const ChartTooltip = RechartsPrimitive.Tooltip;

type TooltipItem = {
  name?: unknown;
  dataKey?: unknown;
  value?: unknown;
  color?: string | undefined;
  type?: string | undefined;
  payload?: unknown;
};

/** The tooltip box in the design tokens: a heading, then each series with its colour. */
export function ChartTooltipContent({
  active,
  payload,
  label,
  className,
  labelFormatter,
  formatter,
}: {
  active?: boolean | undefined;
  payload?: readonly TooltipItem[] | undefined;
  label?: unknown;
  className?: string | undefined;
  /** The tooltip's heading from the hovered point's data, e.g. its date. */
  labelFormatter?: ((label: unknown, payload: readonly TooltipItem[]) => ReactNode) | undefined;
  /** One series' value as shown; defaults to the raw value. */
  formatter?: ((value: unknown, item: TooltipItem) => ReactNode) | undefined;
}) {
  const { config } = useChart();
  if (!active || !payload?.length) return null;
  const heading = labelFormatter ? labelFormatter(label, payload) : (label as ReactNode);
  return (
    <div
      className={cn(
        "grid min-w-32 items-start gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl",
        className,
      )}
    >
      {heading !== undefined && heading !== null && <div className="font-medium">{heading}</div>}
      <div className="grid gap-1.5">
        {payload
          .filter((item) => item.type !== "none")
          .map((item, index) => (
            <div key={String(item.dataKey ?? index)} className="flex w-full items-center gap-2">
              <div
                className="size-2.5 shrink-0 rounded-[2px] bg-(--color-bg)"
                style={{ "--color-bg": item.color } as CSSProperties}
              />
              <div className="flex flex-1 items-center justify-between gap-2 leading-none">
                <span className="text-muted-foreground">
                  {config[String(item.dataKey ?? item.name ?? "value")]?.label ??
                    String(item.name ?? "")}
                </span>
                <span className="font-medium font-mono text-foreground tabular-nums">
                  {formatter ? formatter(item.value, item) : String(item.value ?? "")}
                </span>
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
