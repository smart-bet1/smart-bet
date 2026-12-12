"use client";

import {
  type MatchGridColumn,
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
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useDataGridLabels } from "../../components/use-data-grid-labels.ts";
import { formatDateTime, formatOdds } from "../../i18n/format.ts";
import { recordBazaFilterApplied } from "./actions.ts";
import { FilterButton } from "./filter-button.tsx";
import { MatchTeams, matchName } from "./match-teams.tsx";
import { createPendingSend } from "./pending-send.ts";
import type { PeriodDays } from "./period.ts";
import {
  appliedFilterChange,
  type BazaSearch,
  bazaHref,
  gridFiltersOf,
  isOddsPicked,
  KICKOFF_COLUMN,
  type KnownNames,
  nameOf,
  oddsToneOf,
  opensNewView,
  resultOf,
  turnsPage,
  unreadableOddsOf,
  withFilters,
  withGridFilters,
  withNamesOf,
  withOddsPicked,
  withPeriodDaysMoved,
  withUnreadableOdds,
} from "./view.ts";

// The grid and the filters above it. Every change becomes the page's URL, which the server reads
// to ask the API, so a reload or a shared link shows the same view.

// Typing in an odds field waits this long after the last key before the page is asked again.
const TYPING_DELAY_MS = 500;

type Filter = (change: Parameters<typeof withFilters>[1]) => void;
/** Puts a cell's odds into its column's filter, or takes them out if they are there. */
type PickOdds = (column: MatchGridColumn, price: string) => void;

// The filter row, for the odds cells' names: read from context so a typed key re-renders the
// cells, not the columns, which would re-render the whole grid.
const FilterRowContext = createContext<DataGridFilterValues>({});

function OddsCell({
  column,
  price,
  pickOdds,
}: {
  column: MatchGridColumn;
  price: string;
  pickOdds: PickOdds;
}) {
  const t = useTranslations("Baza");
  const picked = isOddsPicked(useContext(FilterRowContext), column, price);
  const shown = formatOdds(price);
  // No title of its own: the cell's title, the price as the API gave it, stays.
  return (
    <button
      type="button"
      aria-label={t(picked ? "unfilterByOdds" : "filterByOdds", {
        column: t(`columns.${column}`),
        odds: shown,
      })}
      onClick={() => pickOdds(column, price)}
      // Shift+click acts as a plain click, but would also select the table's text up to the last click.
      onMouseDown={(event) => {
        if (event.shiftKey) event.preventDefault();
      }}
      className="w-full text-right hover:underline focus-visible:underline focus-visible:outline-none"
    >
      {shown}
    </button>
  );
}

function useColumns(
  filter: Filter,
  pickOdds: PickOdds,
  timeZone: string,
): readonly DataGridColumn<MatchGridRow>[] {
  const t = useTranslations("Baza");
  // Memoized: new columns re-render the whole grid.
  return useMemo(
    (): readonly DataGridColumn<MatchGridRow>[] => [
      {
        id: "championship",
        header: t("columns.championship"),
        value: (row) => row.championship.name,
        render: (row) => (
          <FilterButton
            title={t("filterByChampionship", { name: row.championship.name })}
            onClick={() => filter({ championshipId: row.championship.id })}
          >
            {row.championship.name}
          </FilterButton>
        ),
        width: 200,
      },
      {
        id: KICKOFF_COLUMN,
        header: t("columns.kickoff"),
        value: (row) => row.kickoffAt,
        render: (row) => formatDateTime(row.kickoffAt, { locale: "ru", timeZone }),
        filter: { type: "dateRange" },
        width: 232,
      },
      {
        id: "match",
        header: t("columns.match"),
        value: matchName,
        render: (row) => <MatchTeams row={row} filterByTeam={(teamId) => filter({ teamId })} />,
        width: 240,
      },
      {
        id: "result",
        header: t("columns.result"),
        value: resultOf,
        numeric: true,
        width: 64,
      },
      ...matchGridColumns.map(
        (column): DataGridColumn<MatchGridRow> => ({
          id: column,
          header: t(`columns.${column}`),
          value: (row) => row.odds[column] ?? "",
          render: (row) => {
            const price = row.odds[column];
            if (price === null || price === undefined) return t("noPrice");
            return <OddsCell column={column} price={price} pickOdds={pickOdds} />;
          },
          numeric: true,
          filter: { type: "odds" },
          tone: (row) => oddsToneOf(row, column),
          width: 76,
        }),
      ),
    ],
    [t, filter, pickOdds, timeZone],
  );
}

const isSide = (value: string): value is TeamSide =>
  (teamSides as readonly string[]).includes(value);

function OtherFilters({
  names,
  search,
  filter,
}: {
  names: KnownNames;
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
            name: nameOf(names, "championship", championshipId) ?? t("filters.unknownChampionship"),
          })}
          <Button variant="outline" size="sm" onClick={() => filter({ championshipId: undefined })}>
            {t("filters.clearChampionship")}
          </Button>
        </span>
      )}
      {teamId !== undefined && (
        <span className="flex items-center gap-2">
          {t("filters.team", { name: nameOf(names, "team", teamId) ?? t("filters.unknownTeam") })}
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
const NO_NAMES: KnownNames = new Map();
const NO_ERRORS: Readonly<Record<string, "odds">> = {};

/** The names the rows have shown in this visit, so the filters stay named on a search without rows. */
function useKnownNames(rows: readonly MatchGridRow[]): KnownNames {
  const [known, setKnown] = useState(NO_NAMES);
  // Adjusted while rendering, like useViewCount: the same map once nothing new is named.
  const names = withNamesOf(known, rows);
  if (names !== known) setKnown(names);
  return names;
}

/**
 * Counts the views the grid has opened, each starting scrolled to the grid's start, and the page
 * turns among them.
 */
function useViewCount(search: BazaSearch, href: string): { views: number; turns: number } {
  const [view, setView] = useState({ href, search, views: 0, turns: 0 });
  // Adjusted while rendering, as React advises for state that follows a prop: the new view's
  // first render already scrolls back.
  if (view.href !== href) {
    const next = {
      href,
      search,
      views: opensNewView(view.search, search) ? view.views + 1 : view.views,
      turns: turnsPage(view.search, search) ? view.turns + 1 : view.turns,
    };
    setView(next);
    return next;
  }
  return view;
}

/**
 * After a page turn the grid's top row is brought into view: the pager sits below 50 rows, and
 * the page's own top is far above them, past the summary.
 */
function useTopInViewOnTurn(turns: number) {
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = top.current;
    if (turns === 0 || element === null) return;
    const { top: at } = element.getBoundingClientRect();
    if (at < 0 || at > window.innerHeight) element.scrollIntoView({ block: "start" });
  }, [turns]);
  return top;
}

export function BazaGrid({
  rows,
  search,
  period,
  timeZone,
  columnErrors,
  trackFilterApplications,
  pageAsOf,
}: {
  rows: readonly MatchGridRow[];
  search: BazaSearch;
  /** The days the search's period covers, shown in the date filter; null without a period. */
  period: PeriodDays | null;
  /** The user's IANA zone: kickoffs are shown in it and the date filter's days are its days. */
  timeZone: string;
  /** Message keys under "Baza.errors" by grid column, for the filters the API refused. */
  columnErrors: Readonly<Record<string, "odds" | "kickoff">>;
  trackFilterApplications: boolean;
  pageAsOf: string | null;
}) {
  const t = useTranslations("Baza");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Typing waits for a pause before it is sent; a URL the grid did not send wins over it.
  const [queue] = useState(() => createPendingSend(TYPING_DELAY_MS));
  const go = useCallback(
    (next: BazaSearch) => {
      const href = bazaHref(next);
      queue.sent(href);
      startTransition(() => router.replace(href, { scroll: false }));
    },
    [router, queue],
  );

  // The filter row is edited here and sent after a pause in typing; until then the URL lags.
  // The period's days as strings: the page sends a new object on each render.
  const periodFrom = period?.from;
  const periodTo = period?.to;
  const shownPeriod = useMemo(
    () =>
      periodFrom === undefined || periodTo === undefined
        ? null
        : { from: periodFrom, to: periodTo },
    [periodFrom, periodTo],
  );
  const fromUrl = useMemo(() => gridFiltersOf(search, shownPeriod), [search, shownPeriod]);
  const [filters, setFilters] = useState<DataGridFilterValues>(fromUrl);
  // Filter row columns whose odds were not sent, as of the last send.
  const [unreadable, setUnreadable] = useState(NO_ERRORS);
  // What a delayed send or a filter click reads: the latest search and filter row, never a
  // render's copy.
  const latest = useRef({ search, filters, period: shownPeriod });
  const committedSearch = useRef(search);
  const application = useRef<{ href: string; before: BazaSearch } | null>(null);
  useEffect(() => {
    latest.current.search = search;
    latest.current.period = shownPeriod;
    committedSearch.current = search;
  }, [search, shownPeriod]);
  // Back, forward or another link changed the URL: the filter row follows, and typing still
  // waiting is dropped. The grid's own earlier send keeps the typing that followed it.
  const href = bazaHref(search);
  useEffect(() => {
    if (pending) return;
    const applied = application.current;
    application.current = null;
    // Use the committed page's snapshot and zone, including after the first timezone refresh.
    if (pageAsOf === null || !trackFilterApplications || applied?.href !== href) return;
    const body = appliedFilterChange(applied.before, search, timeZone, Date.parse(pageAsOf));
    if (body !== null) void recordBazaFilterApplied({ ...body, asOf: pageAsOf }).catch(() => {});
  }, [href, pageAsOf, pending, search, timeZone, trackFilterApplications]);
  useEffect(() => {
    const cancel = () => {
      application.current = null;
    };
    window.addEventListener("popstate", cancel);
    return () => window.removeEventListener("popstate", cancel);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: href stands for the search.
  useEffect(() => {
    if (!queue.urlChanged(href)) return;
    // The grid's own send came back: odds typed but not sent stay in their field, with why.
    const own = queue.isOwn(href);
    const next = own ? withUnreadableOdds(fromUrl, latest.current.filters) : fromUrl;
    latest.current.filters = next;
    setFilters(next);
    setUnreadable(own ? unreadableOddsOf(next) : NO_ERRORS);
  }, [href]);
  // The period's days moved with the URL unchanged (the zone became known, or midnight passed):
  // a row still showing the old days follows, or the next send would turn them into a range.
  const rowPeriod = useRef(shownPeriod);
  useEffect(() => {
    const before = rowPeriod.current;
    rowPeriod.current = shownPeriod;
    const row = latest.current.filters;
    const next = withPeriodDaysMoved(row, before, shownPeriod);
    if (next === row) return;
    latest.current.filters = next;
    setFilters(next);
  }, [shownPeriod]);
  useEffect(() => () => queue.dispose(), [queue]);

  /** Sends the filter row now, with the other filters changed as asked. */
  const send = useCallback<Filter>(
    (change) => {
      const { search: current, filters: row, period: days } = latest.current;
      const next = withFilters(withGridFilters(current, row, days), change);
      // Odds the API would refuse are said under their field, by the grid, not sent.
      setUnreadable(unreadableOddsOf(row));
      // Nothing changed, e.g. only unreadable odds were typed: the page stays as it is.
      if (bazaHref(next) === bazaHref(current)) return;
      // The URL renders later; a send before then must build on this one, not the old search.
      latest.current.search = next;
      application.current = trackFilterApplications
        ? { href: bazaHref(next), before: committedSearch.current }
        : null;
      go(next);
    },
    [go, trackFilterApplications],
  );
  /** A click on an odds cell: the filter row changes as if typed, and is sent at once. */
  const pickOdds = useCallback<PickOdds>(
    (column, price) => {
      const row = withOddsPicked(latest.current.filters, column, price);
      latest.current.filters = row;
      setFilters(row);
      send({});
    },
    [send],
  );
  const columns = useColumns(send, pickOdds, timeZone);
  const labels = useDataGridLabels();

  const onFiltersChange = useCallback(
    (next: DataGridFilterValues) => {
      latest.current.filters = next;
      setFilters(next);
      queue.typed(() => send({}));
    },
    [send, queue],
  );

  const filterErrors = useMemo(
    () =>
      Object.fromEntries(
        Object.entries({ ...unreadable, ...columnErrors }).map(([column, key]) => [
          column,
          t(`errors.${key}`),
        ]),
      ),
    [unreadable, columnErrors, t],
  );
  const names = useKnownNames(rows);
  const { views, turns } = useViewCount(search, href);
  const gridTop = useTopInViewOnTurn(turns);

  return (
    <div className="flex flex-col gap-3" aria-busy={pending || undefined}>
      <OtherFilters names={names} search={search} filter={send} />
      {/* The grid lays itself out as a column; the wrapper only marks where it starts. */}
      <div ref={gridTop} className="flex flex-col">
        <FilterRowContext value={filters}>
          <DataGrid
            label={t("gridLabel")}
            columns={columns}
            rows={rows}
            getRowId={rowKey}
            labels={labels}
            filters={filters}
            filterErrors={filterErrors}
            onFiltersChange={onFiltersChange}
            scrollResetKey={views}
            className={pending ? "opacity-70" : ""}
          />
        </FilterRowContext>
      </div>
    </div>
  );
}
