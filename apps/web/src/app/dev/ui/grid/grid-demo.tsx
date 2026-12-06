"use client";

import { isOddsInPrefixRange, parseOddsPrefix } from "@smart-bet/analytics";
import {
  DataGrid,
  type DataGridColumn,
  type DataGridFilterValues,
  type DataGridLabels,
  type DataGridPagination,
  type DataGridSorting,
  type Density,
} from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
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
          width: 64,
        }),
      ),
    ];
  }, [t]);
}

function useGridLabels(): DataGridLabels {
  const t = useTranslations("DataGrid");
  return {
    selectAll: t("selectAll"),
    dateFrom: t("dateFrom"),
    dateTo: t("dateTo"),
    invalidFilter: t("invalidFilter"),
    empty: t("empty"),
    firstPage: t("firstPage"),
    previousPage: t("previousPage"),
    nextPage: t("nextPage"),
    lastPage: t("lastPage"),
  };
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

// Odds here always have two decimals, so numeric collation orders them like decimals.
const collator = new Intl.Collator("ru", { numeric: true });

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
  return filtered.sort(
    (a, b) => collator.compare(column.value(a), column.value(b)) * (sort.desc ? -1 : 1),
  );
}

function DemoGrid({
  rows,
  density,
  paged,
  virtualize = false,
  height,
}: {
  rows: readonly DemoMatch[];
  density?: Density;
  paged: boolean;
  virtualize?: boolean;
  height?: number;
}) {
  const t = useTranslations("DevUiGridPage");
  const tGrid = useTranslations("DataGrid");
  const columns = useColumns();
  const labels = useGridLabels();
  const [sorting, setSorting] = useState<DataGridSorting>([]);
  const [filters, setFilters] = useState<DataGridFilterValues>({});
  const [pagination, setPagination] = useState<DataGridPagination>({
    pageIndex: 0,
    pageSize: PAGE_SIZE,
  });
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

  return (
    <DataGrid
      label={t("gridLabel")}
      columns={columns}
      rows={shown}
      getRowId={(row) => row.id}
      labels={labels}
      currentRowId={CURRENT_ROW}
      sorting={sorting}
      onSortingChange={(next) => {
        setSorting(next);
        firstPage();
      }}
      filters={filters}
      onFiltersChange={(next) => {
        setFilters(next);
        firstPage();
      }}
      {...(paged
        ? {
            pagination: { pageIndex, pageSize: PAGE_SIZE },
            onPaginationChange: setPagination,
            rowCount: view.length,
            pageStatus: tGrid("pageStatus", { page: pageIndex + 1, count: pageCount }),
          }
        : {})}
      {...(density === undefined ? {} : { density })}
      {...(height === undefined ? {} : { height })}
      virtualize={virtualize}
    />
  );
}

export type GridDemoMode = "all" | "plain" | "virtual";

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
          {(["compact", "comfortable"] as const).map((density) => (
            <div key={density} className="flex flex-col gap-2">
              <h3 className="font-medium text-muted-foreground text-sm">
                {tGrid(`density.${density}`)}
              </h3>
              <DemoGrid rows={SMALL_ROWS} density={density} paged />
            </div>
          ))}
        </section>
      ))}
      {big}
    </div>
  );
}
