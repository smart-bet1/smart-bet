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
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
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

/** The column of the row action that searches a match's twins. */
const TWINS_COLUMN = "twins";

function useColumns(
  filter: Filter,
  findTwins: (row: MatchGridRow) => void,
  timeZone: string,
  /** The markets a twins search compares; null in corridor mode, where every column filters. */
  twinMarkets: readonly string[] | null,
  /** The markets the row action fills from a match's prices. */
  actionMarkets: readonly string[],
): readonly DataGridColumn<MatchGridRow>[] {
  const t = useTranslations("Baza");
  // Stable while the markets' content is: the columns re-render the whole grid.
  const twinKey = twinMarkets?.join(",") ?? null;
  const actionKey = actionMarkets.join(",");
  return useMemo(() => {
    const filtered = twinKey?.split(",") ?? null;
    const filled = actionKey.split(",") as (typeof matchGridColumns)[number][];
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
          const priced = filled.every((market) => (row.odds[market] ?? null) !== null);
          const match = { home: row.home.name, away: row.away.name };
          return (
            <Button
              variant="outline"
              size="sm"
              disabled={!priced}
              aria-label={t("twins.action", match)}
              title={priced ? t("twins.action", match) : t("twins.noPrice")}
              onClick={() => findTwins(row)}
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
  }, [t, filter, findTwins, timeZone, twinKey, actionKey]);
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
  const go = useCallback(
    (next: BazaSearch) => startTransition(() => router.replace(bazaHref(next), { scroll: false })),
    [router],
  );

  // The filter row is edited here and sent after a pause in typing; until then the URL lags.
  const fromUrl = useMemo(() => gridFiltersOf(search), [search]);
  const urlKey = JSON.stringify(fromUrl);
  const [filters, setFilters] = useState<DataGridFilterValues>(fromUrl);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // What a delayed send or a click reads: the latest search and filter row, never a render's copy.
  const latest = useRef({ search, filters });
  useEffect(() => {
    latest.current.search = search;
  }, [search]);
  // Back, forward or a link changed the URL: the filter row follows unless a change is waiting.
  // biome-ignore lint/correctness/useExhaustiveDependencies: urlKey stands for fromUrl's content.
  useEffect(() => {
    if (timer.current !== undefined) return;
    latest.current.filters = fromUrl;
    setFilters(fromUrl);
  }, [urlKey]);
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
  const twins = modeOf(search) === "twins";
  const columns = useColumns(
    send,
    findTwins,
    timeZone,
    twins ? twinMarketsOf(search) : null,
    twins ? twinMarketsOf(search) : DEFAULT_TWIN_MARKETS,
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
