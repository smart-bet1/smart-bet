"use client";

import { compareDecimal, isOddsInPrefixRange, parseOddsPrefix } from "@smart-bet/analytics";
import type { FeedbackFilters } from "@smart-bet/contracts";
import {
  DataGrid,
  type DataGridCellTone,
  type DataGridColumn,
  type DataGridFilterValues,
  type DataGridPagination,
  type DataGridSorting,
  type Density,
} from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { useDataGridLabels } from "../../../../components/use-data-grid-labels.ts";
import { useFeedbackFilters } from "../../../../components/use-feedback-filters.ts";
import { formatDate, formatOdds } from "../../../../i18n/format.ts";
import { type DemoMatch, demoMatches, LEAGUES, ODDS_COLUMNS } from "./demo-matches.ts";

// The caller's half of the data grid: it owns sorting, filters and pages, and applies them. Here
// that happens in the browser over made-up rows; in the product it is an API request.

const SMALL_ROWS = demoMatches(60);
const BIG_ROWS = demoMatches(1000, 11);
const CURRENT_ROW = "4";
const PAGE_SIZE = 12;
const DATE_ZONE = { locale: "ru", timeZone: "UTC" } as const;

function useColumns(): readonly DataGridColumn<DemoMatch>[] {
  const t = useTranslations("DevUiGridPage");
  return useMemo(() => {
    const team = (number: number) => t("team", { number });
    return [
      {
        id: "date",
        header: t("columns.date"),
        value: (m) => m.date,
        render: (m) => formatDate(`${m.date}T00:00:00Z`, DATE_ZONE),
        sortable: true,
        filter: { type: "dateRange" },
        width: 232,
      },
      {
        id: "league",
        header: t("columns.league"),
        value: (m) => m.league,
        render: (m) => t(`leagues.${m.league}`),
        sortable: true,
        filter: {
          type: "select",
          options: LEAGUES.map((league) => ({ value: league, label: t(`leagues.${league}`) })),
        },
        width: 170,
      },
      {
        id: "home",
        header: t("columns.home"),
        value: (m) => team(m.home),
        sortable: true,
        filter: { type: "text" },
        width: 110,
      },
      {
        id: "away",
        header: t("columns.away"),
        value: (m) => team(m.away),
        sortable: true,
        filter: { type: "text" },
        width: 110,
      },
      {
        id: "score",
        header: t("columns.score"),
        value: (m) => `${m.homeGoals}:${m.awayGoals}`,
        filter: { type: "text" },
        numeric: true,
        width: 64,
      },
      ...ODDS_COLUMNS.map(
        (column): DataGridColumn<DemoMatch> => ({
          id: column,
          header: t(`columns.${column}`),
          value: (m) => m.odds[column],
          render: (m) => formatOdds(m.odds[column]),
          numeric: true,
          sortable: true,
          filter: { type: "oddsPrefix" },
          tone: (m) => (m.won.has(column) ? "win" : undefined),
          // Fits the longest demo odds, e.g. 2.1875 or 412.50, in the comfortable density.
          width: 76,
        }),
      ),
    ];
  }, [t]);
}

function matches(
  row: DemoMatch,
  columns: readonly DataGridColumn<DemoMatch>[],
  filters: DataGridFilterValues,
) {
  return columns.every((column) => {
    const filter = filters[column.id];
    if (filter === undefined || column.filter === undefined) return true;
    const value = column.value(row);
    if (typeof filter !== "string") {
      return (
        (filter.from === "" || value >= filter.from) && (filter.to === "" || value <= filter.to)
      );
    }
    switch (column.filter.type) {
      case "oddsPrefix": {
        const prefix = parseOddsPrefix(filter);
        // An unreadable prefix is marked in the grid and does not filter.
        return prefix.kind !== "range" || isOddsInPrefixRange(value, prefix);
      }
      case "select":
        return value === filter;
      default:
        return value.toLocaleLowerCase("ru").includes(filter.toLocaleLowerCase("ru"));
    }
  });
}

// oddsPrefix columns sort by exact decimal value; the rest (teams, scores, ISO dates) by
// numeric-aware collation.
const collator = new Intl.Collator("ru", { numeric: true });

function compareValues(column: DataGridColumn<DemoMatch>, a: DemoMatch, b: DemoMatch): number {
  return column.filter?.type === "oddsPrefix"
    ? compareDecimal(column.value(a), column.value(b))
    : collator.compare(column.value(a), column.value(b));
}

function applyView(
  rows: readonly DemoMatch[],
  columns: readonly DataGridColumn<DemoMatch>[],
  filters: DataGridFilterValues,
  sorting: DataGridSorting,
) {
  const filtered = rows.filter((row) => matches(row, columns, filters));
  const sort = sorting[0];
  const column = columns.find((c) => c.id === sort?.id);
  if (sort === undefined || column === undefined) return filtered;
  return filtered.sort((a, b) => compareValues(column, a, b) * (sort.desc ? -1 : 1));
}

function DemoGrid({
  rows,
  density,
  paged,
  virtualize = false,
  height,
  reportsFilters = false,
}: {
  rows: readonly DemoMatch[];
  density?: Density;
  paged: boolean;
  virtualize?: boolean;
  height?: number;
  /** This grid's filters and sorting are the page's, attached to feedback. */
  reportsFilters?: boolean;
}) {
  const t = useTranslations("DevUiGridPage");
  const tGrid = useTranslations("DataGrid");
  const columns = useColumns();
  const labels = useDataGridLabels();
  const [sorting, setSorting] = useState<DataGridSorting>([]);
  const [filters, setFilters] = useState<DataGridFilterValues>({});
  const [pagination, setPagination] = useState<DataGridPagination>({
    pageIndex: 0,
    pageSize: PAGE_SIZE,
  });
  const reported = useMemo(
    (): FeedbackFilters => ({
      filters: Object.fromEntries(
        Object.entries(filters).map(([id, value]) => [
          id,
          typeof value === "string" ? value : { from: value.from, to: value.to },
        ]),
      ),
      sorting: sorting.map(({ id, desc }) => ({ id, desc })),
    }),
    [filters, sorting],
  );
  useFeedbackFilters(reportsFilters ? reported : null);
  const view = useMemo(
    () => applyView(rows, columns, filters, sorting),
    [rows, columns, filters, sorting],
  );
  const pageCount = Math.max(1, Math.ceil(view.length / PAGE_SIZE));
  const pageIndex = Math.min(pagination.pageIndex, pageCount - 1);
  const shown = useMemo(
    () => (paged ? view.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE) : view),
    [paged, view, pageIndex],
  );
  const firstPage = () => setPagination((current) => ({ ...current, pageIndex: 0 }));

  const common = {
    label: t("gridLabel"),
    columns,
    rows: shown,
    getRowId: (row: DemoMatch) => row.id,
    labels,
    currentRowId: CURRENT_ROW,
    sorting,
    onSortingChange: (next: DataGridSorting) => {
      setSorting(next);
      firstPage();
    },
    filters,
    onFiltersChange: (next: DataGridFilterValues) => {
      setFilters(next);
      firstPage();
    },
    ...(density === undefined ? {} : { density }),
    ...sizing(height, virtualize),
  };
  return paged ? (
    <DataGrid
      {...common}
      pagination={{ pageIndex, pageSize: PAGE_SIZE }}
      onPaginationChange={setPagination}
      rowCount={view.length}
      pageStatus={tGrid("pageStatus", { page: pageIndex + 1, count: pageCount })}
    />
  ) : (
    <DataGrid {...common} />
  );
}

export type GridDemoMode = "all" | "plain" | "virtual";

type ToneRow = { tone: DataGridCellTone | "default"; value: string };
const TONE_ROWS: readonly ToneRow[] = [
  { tone: "default", value: "2.10" },
  { tone: "win", value: "2.10" },
  { tone: "positive", value: "+12.40" },
  { tone: "negative", value: "-12.40" },
  { tone: "half-win", value: "2.10" },
  { tone: "half-loss", value: "2.10" },
  { tone: "void", value: "2.10" },
];

function ToneDemo({ density }: { density: Density }) {
  const t = useTranslations("DevUiGridPage");
  const labels = useDataGridLabels();
  const columns = useMemo(
    (): readonly DataGridColumn<ToneRow>[] => [
      {
        id: "state",
        header: t("tones.state"),
        value: (row) => t(`tones.${row.tone}`),
        width: 260,
      },
      {
        id: "value",
        header: t("tones.value"),
        value: (row) => row.value,
        numeric: true,
        tone: (row) => (row.tone === "default" ? undefined : row.tone),
        width: 180,
      },
    ],
    [t],
  );
  return (
    <DataGrid
      label={t("tones.title")}
      labels={labels}
      columns={columns}
      rows={TONE_ROWS}
      getRowId={(row) => row.tone}
      density={density}
    />
  );
}

export function GridDemo({ mode }: { mode: GridDemoMode }) {
  const t = useTranslations("DevUiGridPage");
  const tGrid = useTranslations("DataGrid");
  const [virtualize, setVirtualize] = useState(mode === "virtual");

  const big = (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-4">
        <h2 className="font-semibold text-lg">{t("big")}</h2>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={virtualize}
            onChange={(event) => setVirtualize(event.target.checked)}
          />
          {t("virtualize")}
        </label>
      </div>
      <DemoGrid
        key={String(virtualize)}
        rows={BIG_ROWS}
        paged={false}
        virtualize={virtualize}
        height={640}
        reportsFilters
      />
    </section>
  );
  if (mode !== "all") return big;

  return (
    <div className="flex flex-col gap-8">
      {(["light", "dark"] as const).map((theme) => (
        <section
          key={theme}
          className={`${theme} flex flex-col gap-4 rounded-lg border border-border bg-background p-4 text-foreground`}
        >
          <h2 className="font-semibold text-lg">{t(theme)}</h2>
          <p className="text-muted-foreground text-sm">{t("tones.note")}</p>
          {(["compact", "comfortable"] as const).map((density) => (
            <div key={density} className="flex flex-col gap-2">
              <h3 className="font-medium text-muted-foreground text-sm">
                {tGrid(`density.${density}`)}
              </h3>
              <ToneDemo density={density} />
              <DemoGrid rows={SMALL_ROWS} density={density} paged />
            </div>
          ))}
        </section>
      ))}
      {big}
    </div>
  );
}

/** A height caps the grid; only a capped grid can render just the rows in view. */
function sizing(height: number | undefined, virtualize: boolean) {
  if (height === undefined) return {};
  return virtualize ? { virtualize: true as const, height } : { height };
}
