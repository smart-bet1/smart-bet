"use client";

import {
  DEFAULT_TWIN_MARKETS,
  type MatchGridRow,
  matchGridColumns,
  type TeamSide,
  teamSides,
} from "@smart-bet/contracts";
import {
  Button,
  DataGrid,
  type DataGridColumn,
  type DataGridFilterValues,
  NativeSelect,
  NativeSelectOption,
} from "@smart-bet/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { useDataGridLabels } from "../../components/use-data-grid-labels.ts";
import { formatDateTime, formatOdds } from "../../i18n/format.ts";
import {
  type BazaSearch,
  bazaHref,
  gridFiltersOf,
  KICKOFF_COLUMN,
  modeOf,
  nameOf,
  resultOf,
  type SearchMode,
  twinMarketsOf,
  withFilters,
  withGridFilters,
  withTwinsOf,
} from "./view.ts";

// The grid and the filters above it. Every change becomes the page's URL, which the server reads
// to ask the API, so a reload or a shared link shows the same view.

// Typing in an odds field waits this long after the last key before the page is asked again.
const TYPING_DELAY_MS = 500;

type Filter = (change: Parameters<typeof withFilters>[1]) => void;

/** The search's mode and the markets a twins search compares. */
type TwinsView = { mode: SearchMode; markets: readonly string[] };

/** The column of the row action that searches a match's twins. */
const TWINS_COLUMN = "twins";

function useColumns(
  filter: Filter,
  findTwins: (row: MatchGridRow) => void,
  timeZone: string,
  twins: TwinsView,
  /** Id of the hidden reason a row action without the prices it needs is described by. */
  noPriceId: string,
): readonly DataGridColumn<MatchGridRow>[] {
  const t = useTranslations("Baza");
  // Stable while the markets' content is: the columns re-render the whole grid.
  const { mode } = twins;
  const marketsKey = twins.markets.join(",");
  return useMemo(() => {
    const markets = marketsKey.split(",");
    // Corridor: every odds column filters, and the row action fills 1X2.
    const filtered = mode === "twins" ? markets : null;
    const filled = (mode === "twins" ? markets : DEFAULT_TWIN_MARKETS) as readonly string[];
    const filterButton = (label: string, title: string, onClick: () => void) => (
      <button
        type="button"
        title={title}
        onClick={onClick}
        className="max-w-full truncate text-left hover:underline focus-visible:underline focus-visible:outline-none"
      >
        {label}
      </button>
    );
    const team = (side: "home" | "away") => ({
      id: side,
      header: t(`columns.${side}Team`),
      value: (row: MatchGridRow) => row[side].name,
      render: (row: MatchGridRow) =>
        filterButton(row[side].name, t("filterByTeam", { name: row[side].name }), () =>
          filter({ teamId: row[side].id }),
        ),
      width: 150,
    });
    return [
      {
        id: "championship",
        header: t("columns.championship"),
        value: (row) => row.championship.name,
        render: (row) =>
          filterButton(
            row.championship.name,
            t("filterByChampionship", { name: row.championship.name }),
            () => filter({ championshipId: row.championship.id }),
          ),
        width: 200,
      },
      {
        id: KICKOFF_COLUMN,
        header: t("columns.kickoff", { timeZone }),
        value: (row) => row.kickoffAt,
        render: (row) => formatDateTime(row.kickoffAt, { locale: "ru", timeZone }),
        filter: { type: "dateRange" },
        width: 232,
      },
      { ...team("home"), id: "homeTeam" },
      { ...team("away"), id: "awayTeam" },
      {
        id: "result",
        header: t("columns.result"),
        value: resultOf,
        numeric: true,
        width: 64,
      },
      {
        id: TWINS_COLUMN,
        header: t("columns.twins"),
        value: () => "",
        render: (row) => {
          const priced = filled.every(
            (market) => (row.odds[market as (typeof matchGridColumns)[number]] ?? null) !== null,
          );
          const match = { home: row.home.name, away: row.away.name };
          // Unavailable, not disabled: it stays focusable and its reason is read out.
          return (
            <Button
              variant="outline"
              size="sm"
              aria-label={t("twins.action", match)}
              aria-disabled={priced ? undefined : true}
              aria-describedby={priced ? undefined : noPriceId}
              className={priced ? undefined : "cursor-not-allowed opacity-50"}
              onClick={priced ? () => findTwins(row) : undefined}
            >
              {t("twins.button")}
            </Button>
          );
        },
        width: 112,
      },
      ...matchGridColumns.map(
        (column): DataGridColumn<MatchGridRow> => ({
          id: column,
          header: t(`columns.${column}`),
          value: (row) => row.odds[column] ?? "",
          render: (row) => {
            const price = row.odds[column];
            return price === null || price === undefined ? t("noPrice") : formatOdds(price);
          },
          numeric: true,
          // A twins search takes values on its markets only; the API refuses the others.
          ...(filtered === null || filtered.includes(column)
            ? { filter: { type: "odds" } as const }
            : {}),
          tone: (row) => (row.outcomes[column] === "win" ? "win" : undefined),
          width: 76,
        }),
      ),
    ];
  }, [t, filter, findTwins, timeZone, mode, marketsKey, noPriceId]);
}

const isSide = (value: string): value is TeamSide =>
  (teamSides as readonly string[]).includes(value);

function OtherFilters({
  rows,
  search,
  filter,
}: {
  rows: readonly MatchGridRow[];
  search: BazaSearch;
  filter: Filter;
}) {
  const t = useTranslations("Baza");
  const { championshipId, teamId } = search;
  const side = search.side !== undefined && isSide(search.side) ? search.side : "either";
  if (championshipId === undefined && teamId === undefined)
    return <p className="text-muted-foreground text-sm">{t("filters.hint")}</p>;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
      {championshipId !== undefined && (
        <span className="flex items-center gap-2">
          {t("filters.championship", {
            name: nameOf(rows, "championship", championshipId) ?? t("filters.unknownChampionship"),
          })}
          <Button variant="outline" size="sm" onClick={() => filter({ championshipId: undefined })}>
            {t("filters.clearChampionship")}
          </Button>
        </span>
      )}
      {teamId !== undefined && (
        <span className="flex items-center gap-2">
          {t("filters.team", { name: nameOf(rows, "team", teamId) ?? t("filters.unknownTeam") })}
          <NativeSelect
            size="sm"
            aria-label={t("filters.side")}
            value={side}
            onChange={(event) =>
              filter({ side: event.target.value === "either" ? undefined : event.target.value })
            }
          >
            {teamSides.map((option) => (
              <NativeSelectOption key={option} value={option}>
                {t(`filters.sides.${option}`)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Button variant="outline" size="sm" onClick={() => filter({ teamId: undefined })}>
            {t("filters.clearTeam")}
          </Button>
        </span>
      )}
    </div>
  );
}

const rowKey = (row: MatchGridRow) => row.id;

export function BazaGrid({
  rows,
  search,
  timeZone,
  columnErrors,
}: {
  rows: readonly MatchGridRow[];
  search: BazaSearch;
  /** The user's IANA zone: kickoffs are shown in it and the date filter's days are its days. */
  timeZone: string;
  /** Message keys under "Baza.errors" by grid column, for the filters the API refused. */
  columnErrors: Readonly<Record<string, "odds" | "kickoff">>;
}) {
  const t = useTranslations("Baza");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // The URL this grid last asked for: a URL change that is not it came from elsewhere.
  const sentHref = useRef<string | null>(null);
  const go = useCallback(
    (next: BazaSearch) => {
      const href = bazaHref(next);
      sentHref.current = href;
      startTransition(() => router.replace(href, { scroll: false }));
    },
    [router],
  );

  // The filter row is edited here and sent after a pause in typing; until then the URL lags.
  const fromUrl = useMemo(() => gridFiltersOf(search), [search]);
  const [filters, setFilters] = useState<DataGridFilterValues>(fromUrl);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // What a delayed send or a click reads: the latest search and filter row, never a render's copy.
  const latest = useRef({ search, filters });
  useEffect(() => {
    latest.current.search = search;
  }, [search]);
  // Back, forward, a mode link or the markets picker changed the URL: the filter row follows, and
  // typing still waiting is dropped. The grid's own earlier send keeps the typing that followed it.
  const href = bazaHref(search);
  // biome-ignore lint/correctness/useExhaustiveDependencies: href stands for the search.
  useEffect(() => {
    if (timer.current !== undefined) {
      if (href === sentHref.current) return;
      clearTimeout(timer.current);
      timer.current = undefined;
    }
    latest.current.filters = fromUrl;
    setFilters(fromUrl);
  }, [href]);
  useEffect(() => () => clearTimeout(timer.current), []);

  /** Sends the filter row now, with the other filters changed as asked. */
  const send = useCallback<Filter>(
    (change) => {
      clearTimeout(timer.current);
      timer.current = undefined;
      const { search: current, filters: row } = latest.current;
      const next = withFilters(withGridFilters(current, row), change);
      // The URL renders later; a send before then must build on this one, not the old search.
      latest.current.search = next;
      go(next);
    },
    [go],
  );
  /** Searches a match's twins on the chosen markets, keeping the other filters. */
  const findTwins = useCallback(
    (row: MatchGridRow) => {
      const { search: current, filters: typed } = latest.current;
      const next = withTwinsOf(withGridFilters(current, typed), row);
      if (next === null) return;
      clearTimeout(timer.current);
      timer.current = undefined;
      latest.current.search = next;
      go(next);
    },
    [go],
  );
  const mode = modeOf(search);
  const noPriceId = useId();
  const columns = useColumns(
    send,
    findTwins,
    timeZone,
    { mode, markets: twinMarketsOf(search) },
    noPriceId,
  );
  const labels = useDataGridLabels();

  const onFiltersChange = useCallback(
    (next: DataGridFilterValues) => {
      latest.current.filters = next;
      setFilters(next);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => send({}), TYPING_DELAY_MS);
    },
    [send],
  );

  const filterErrors = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(columnErrors).map(([column, key]) => [column, t(`errors.${key}`)]),
      ),
    [columnErrors, t],
  );

  return (
    <div className="flex flex-col gap-3" aria-busy={pending || undefined}>
      <OtherFilters rows={rows} search={search} filter={send} />
      <span id={noPriceId} className="sr-only">
        {t("twins.noPrice")}
      </span>
      <DataGrid
        label={t("gridLabel")}
        columns={columns}
        rows={rows}
        getRowId={rowKey}
        labels={labels}
        filters={filters}
        filterErrors={filterErrors}
        onFiltersChange={onFiltersChange}
        className={pending ? "opacity-70" : ""}
      />
    </div>
  );
}
