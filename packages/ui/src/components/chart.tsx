"use client";

import {
  type ComponentProps,
  type ComponentType,
  type CSSProperties,
  createContext,
  type ReactNode,
  useContext,
  useId,
} from "react";
import * as RechartsPrimitive from "recharts";
import { cn } from "../lib/utils.ts";

// shadcn/ui Chart (CLI 4, `add chart --view`), trimmed to what the apps use: the container, its
// theme colours and the tooltip. The legend is left out until a chart needs one. The CLI's
// selectors that match Recharts' default stroke colours by value now restyle those elements
// unconditionally with token utilities: no raw colour leaves globals.css.

// Format: { THEME_NAME: CSS_SELECTOR }
const THEMES = { light: "", dark: ".dark" } as const;

const INITIAL_DIMENSION = { width: 320, height: 200 } as const;

export type ChartConfig = Record<
  string,
  {
    label?: ReactNode;
    icon?: ComponentType;
  } & (
    | { color?: string; theme?: never }
    | { color?: never; theme: Record<keyof typeof THEMES, string> }
  )
>;

type ChartContextProps = { config: ChartConfig };

const ChartContext = createContext<ChartContextProps | null>(null);

function useChart() {
  const context = useContext(ChartContext);
  if (!context) throw new Error("useChart must be used within a <ChartContainer />");
  return context;
}

/** Sizes a Recharts chart to its box and sets `--color-<key>` for every series in `config`. */
export function ChartContainer({
  id,
  className,
  children,
  config,
  initialDimension = INITIAL_DIMENSION,
  ...props
}: ComponentProps<"div"> & {
  config: ChartConfig;
  children: ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>["children"];
  initialDimension?: { width: number; height: number };
}) {
  const uniqueId = useId();
  const chartId = `chart-${id ?? uniqueId.replace(/:/g, "")}`;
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
        <RechartsPrimitive.ResponsiveContainer initialDimension={initialDimension}>
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  );
}

/** The `--color-<key>` variables of a chart, per theme. Colours come in as token references. */
export function ChartStyle({ id, config }: { id: string; config: ChartConfig }) {
  const colorConfig = Object.entries(config).filter(([, item]) => item.theme ?? item.color);
  if (colorConfig.length === 0) return null;
  const css = Object.entries(THEMES)
    .map(([theme, prefix]) => {
      const variables = colorConfig
        .map(([key, item]) => {
          const color = item.theme?.[theme as keyof typeof THEMES] ?? item.color;
          return color ? `  --color-${key}: ${color};` : null;
        })
        .filter((line) => line !== null)
        .join("\n");
      return `${prefix} [data-chart=${id}] {\n${variables}\n}`;
    })
    .join("\n");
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

export type ChartTooltipContentProps = {
  active?: boolean | undefined;
  payload?: readonly TooltipItem[] | undefined;
  label?: unknown;
  className?: string | undefined;
  /** The tooltip's heading from the hovered point's data, e.g. its date. */
  labelFormatter?: ((label: unknown, payload: readonly TooltipItem[]) => ReactNode) | undefined;
  /** One series' value as shown; defaults to the raw value. */
  formatter?: ((value: unknown, item: TooltipItem) => ReactNode) | undefined;
  hideLabel?: boolean | undefined;
  hideIndicator?: boolean | undefined;
};

function itemConfigOf(config: ChartConfig, item: TooltipItem) {
  const key = String(item.dataKey ?? item.name ?? "value");
  return config[key];
}

/** The tooltip box in the design tokens: a heading, then each series with its colour. */
export function ChartTooltipContent({
  active,
  payload,
  label,
  className,
  labelFormatter,
  formatter,
  hideLabel = false,
  hideIndicator = false,
}: ChartTooltipContentProps) {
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
      {!hideLabel && heading !== undefined && heading !== null && (
        <div className="font-medium">{heading}</div>
      )}
      <div className="grid gap-1.5">
        {payload
          .filter((item) => item.type !== "none")
          .map((item, index) => {
            const itemConfig = itemConfigOf(config, item);
            return (
              <div
                key={String(item.dataKey ?? index)}
                className="flex w-full items-center gap-2 [&>svg]:size-2.5 [&>svg]:text-muted-foreground"
              >
                {itemConfig?.icon ? (
                  <itemConfig.icon />
                ) : (
                  !hideIndicator && (
                    <div
                      className="size-2.5 shrink-0 rounded-[2px] bg-(--color-bg)"
                      style={{ "--color-bg": item.color } as CSSProperties}
                    />
                  )
                )}
                <div className="flex flex-1 items-center justify-between gap-2 leading-none">
                  <span className="text-muted-foreground">
                    {itemConfig?.label ?? String(item.name ?? "")}
                  </span>
                  <span className="font-medium font-mono text-foreground tabular-nums">
                    {formatter ? formatter(item.value, item) : String(item.value ?? "")}
                  </span>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}
