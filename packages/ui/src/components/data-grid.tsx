"use client";

import { parseOddsPrefix } from "@smart-bet/analytics";
import {
  type ColumnDef,
  createColumnHelper,
  flexRender,
  functionalUpdate,
  type PaginationState,
  type Row,
  type RowData,
  rowPaginationFeature,
  rowSortingFeature,
  type SortingState,
  tableFeatures,
  type Updater,
  useTable,
} from "@tanstack/react-table";
import {
  type KeyboardEvent,
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Density } from "../data-grid/density.ts";
import { subscribeToDensity } from "../data-grid/density.ts";
import { filterArrowStep } from "../data-grid/filter-navigation.ts";
import {
  type DataGridFilter,
  type DataGridFilterValue,
  type DataGridFilterValues,
  type DateRangeFilterValue,
  dateRangeValue,
  EMPTY_DATE_RANGE,
  withFilterValue,
} from "../data-grid/filters.ts";
import { headerShift } from "../data-grid/header-shift.ts";
import { type VisibleRows, visibleRows } from "../data-grid/visible-rows.ts";
import { cn } from "../lib/utils.ts";
import { buttonVariants } from "./button.tsx";
import { tableCellVariants } from "./table.tsx";

export type {
  DataGridFilter,
  DataGridFilterValue,
  DataGridFilterValues,
  DataGridSelectOption,
  DateRangeFilterValue,
} from "../data-grid/filters.ts";

// The dense analysis grid of База, Линия дня and the admin area. It renders and reports state;
// sorting, filtering and paging the data is the caller's job (usually the API), so every state
// slice is controlled and TanStack Table runs with manual sorting and pagination.

export type DataGridSorting = SortingState;
export type DataGridPagination = PaginationState;
export type DataGridCellTone = "win" | "positive" | "negative" | "half-win" | "half-loss" | "void";

export type DataGridColumn<TRow> = {
  id: string;
  header: string;
  /** The cell's value as text: odds and amounts as decimal strings, never JS numbers. */
  value: (row: TRow) => string;
  /** Display of the cell; defaults to the value. */
  render?: (row: TRow) => ReactNode;
  /**
   * Right-aligned tabular figures. A numeric cell is never cut with an ellipsis: if the column is
   * too narrow it clips, and the value is in the cell's title.
   */
  numeric?: boolean;
  sortable?: boolean;
  filter?: DataGridFilter;
  /** "win" fills the cell solid green: the outcome that happened. */
  tone?: (row: TRow) => DataGridCellTone | undefined;
  /** Width in px. Fixed, so columns do not jump as rows scroll in and out. */
  width: number;
};

export type DataGridLabels = {
  /** The empty choice of a select filter. */
  selectAll: string;
  dateFrom: string;
  dateTo: string;
  /** Said and shown on an odds prefix filter that cannot be read, e.g. "2..1". */
  invalidOddsPrefix: string;
  /** Shown instead of rows when there are none. */
  empty: string;
  /** Accessible name of the page buttons. */
  pagination: string;
  firstPage: string;
  previousPage: string;
  nextPage: string;
  lastPage: string;
};

type BaseProps<TRow> = {
  /** Keep the array stable (module scope or useMemo): a new array rebuilds every column. */
  columns: readonly DataGridColumn<TRow>[];
  rows: readonly TRow[];
  getRowId: (row: TRow) => string;
  /** Keep the object stable: a new one re-renders the filter row. */
  labels: DataGridLabels;
  /** Accessible name of the grid. */
  label: string;
  /** The row of the match being analysed. */
  currentRowId?: string | undefined;
  /** Sorting is offered only when the caller handles it. */
  sorting?: DataGridSorting;
  onSortingChange?: (sorting: DataGridSorting) => void;
  /** The filter row is shown only when the caller handles it. */
  filters?: DataGridFilterValues;
  /**
   * Why a column's filter was refused (e.g. by the API), by column id: shown under its control,
   * which is marked invalid. Keep the object stable, like labels.
   */
  filterErrors?: Readonly<Record<string, string>>;
  /** Keep it stable (useCallback) like labels: a new function re-renders the filter row. */
  onFiltersChange?: (filters: DataGridFilterValues) => void;
  /** Overrides the density chosen on this device. */
  density?: Density;
  /** When it changes, the scroll area goes back to its top left corner: the caller's new view. */
  scrollResetKey?: string | number;
  className?: string;
};

/** Server-side pages: the caller fetches the page and passes its rows. All or nothing. */
type PaginationProps =
  | {
      pagination?: never;
      onPaginationChange?: never;
      rowCount?: never;
      pageStatus?: never;
    }
  | {
      pagination: DataGridPagination;
      onPaginationChange: (pagination: DataGridPagination) => void;
      /** Rows across all pages. */
      rowCount: number;
      /** Text beside the page buttons, e.g. "Страница 2 из 40"; announced when it changes. */
      pageStatus?: ReactNode;
    };

type SizeProps =
  | {
      virtualize?: false;
      /**
       * Maximum height of the scroll area in px. Without it the grid grows with its rows and the
       * page scrolls; the header and filter row then follow the page down to the grid's end.
       */
      height?: number;
    }
  | {
      /** Render only the rows in view of the scroll area, which needs a height. */
      virtualize: true;
      height: number;
    };

export type DataGridProps<TRow extends RowData> = BaseProps<TRow> & PaginationProps & SizeProps;

const features = tableFeatures({ rowSortingFeature, rowPaginationFeature });
type Features = typeof features;

// Sizes come from CSS variables keyed on data-grid-density (globals.css), so the density applied
// before first paint is the one rendered: React never needs to know it.
const CELL =
  "h-(--grid-row-height) px-(--grid-cell-padding) text-(length:--grid-font-size) leading-(--grid-line-height)";
const CONTROL_SIZE = "h-(--grid-control-height) text-(length:--grid-font-size)";

// Rows rendered before the first measurement and beyond each edge of the viewport.
const FIRST_RENDER_ROWS = 60;
const OVERSCAN_ROWS = 10;
// Compact row height in px until a real row is measured: --grid-row-height in globals.css
// (1.75rem at a 16px root font size).
const ESTIMATED_ROW_HEIGHT = 28;

export function DataGrid<TRow extends RowData>(props: DataGridProps<TRow>) {
  const {
    columns,
    labels,
    label,
    currentRowId,
    filters,
    filterErrors,
    onFiltersChange,
    density,
    scrollResetKey,
    className,
  } = props;
  const paged = props.pagination !== undefined;

  const table = useGridTable(props);

  const columnsById = useMemo(
    () => new Map(columns.map((column) => [column.id, column])),
    [columns],
  );
  const onFilterChange = useCallback(
    (columnId: string, value: DataGridFilterValue) =>
      onFiltersChange?.(withFilterValue(filters ?? {}, columnId, value)),
    [filters, onFiltersChange],
  );
  const headers = table.getHeaderGroups()[0]?.headers ?? [];
  const tableRows = table.getRowModel().rows;
  const showFilters = onFiltersChange !== undefined && columns.some((c) => c.filter);

  const scrollRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const headRef = useRef<HTMLTableSectionElement>(null);
  useHeaderFollowsPage(props.height === undefined, scrollRef, headRef);
  const rowWindow = useRowWindow({
    enabled: props.virtualize === true,
    rowCount: tableRows.length,
    scrollRef,
    bodyRef,
  });
  const virtual = props.virtualize === true;
  const shownRows = virtual ? tableRows.slice(rowWindow.start, rowWindow.end) : tableRows;
  const totalWidth = columns.reduce((sum, column) => sum + column.width, 0);
  // With windowing, screen readers learn the full row count and each row's place from aria-row*.
  const headerRows = showFilters ? 2 : 1;
  const bodyRows = Math.max(tableRows.length, 1);

  // Before paint, so a new view never shows the last one's scroll position.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key is the trigger, not read.
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (scroll === null) return;
    scroll.scrollLeft = 0;
    scroll.scrollTop = 0;
  }, [scrollResetKey]);

  return (
    <div
      data-slot="data-grid"
      data-grid-density={density}
      className={cn("flex flex-col", className)}
    >
      <div
        ref={scrollRef}
        onScroll={virtual ? rowWindow.update : undefined}
        className="relative overflow-auto rounded-md border border-border"
        style={props.height === undefined ? undefined : { maxHeight: props.height }}
      >
        <table
          aria-label={label}
          aria-rowcount={virtual ? headerRows + bodyRows : undefined}
          className="table-fixed border-separate border-spacing-0 tabular-nums"
          style={{ width: totalWidth, minWidth: "100%" }}
        >
          <colgroup>
            {columns.map((column) => (
              <col key={column.id} style={{ width: column.width }} />
            ))}
          </colgroup>
          <thead ref={headRef} className="sticky top-0 z-10">
            <tr aria-rowindex={virtual ? 1 : undefined}>
              {headers.map((header) => (
                <HeaderCell
                  key={header.id}
                  title={flexRender(header.column.columnDef.header, header.getContext())}
                  sorted={header.column.getIsSorted()}
                  onSort={
                    header.column.getCanSort() ? header.column.getToggleSortingHandler() : undefined
                  }
                  numeric={columnsById.get(header.column.id)?.numeric === true}
                />
              ))}
            </tr>
            {showFilters && (
              <FilterRow
                ariaRowIndex={virtual ? 2 : undefined}
                columns={columns}
                values={filters ?? EMPTY_FILTERS}
                errors={filterErrors ?? EMPTY_ERRORS}
                onChange={onFilterChange}
                labels={labels}
              />
            )}
          </thead>
          <tbody ref={bodyRef}>
            <PaddingRow height={rowWindow.paddingTop} columnCount={columns.length} />
            {shownRows.map((row) => (
              <GridRow
                key={row.id}
                row={row}
                columnsById={columnsById}
                current={row.id === currentRowId}
                ariaRowIndex={virtual ? row.index + headerRows + 1 : undefined}
              />
            ))}
            <PaddingRow height={rowWindow.paddingBottom} columnCount={columns.length} />
            {tableRows.length === 0 && (
              <tr aria-rowindex={virtual ? headerRows + 1 : undefined}>
                <td
                  colSpan={columns.length}
                  className={cn("text-center text-muted-foreground", CELL)}
                >
                  {labels.empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {paged && (
        <nav
          aria-label={labels.pagination}
          className="flex items-center justify-end gap-1 pt-2 text-sm"
        >
          <span aria-live="polite" className="mr-2 text-muted-foreground">
            {props.pageStatus}
          </span>
          <PageButton
            label={labels.firstPage}
            mark="«"
            disabled={!table.getCanPreviousPage()}
            onClick={table.firstPage}
          />
          <PageButton
            label={labels.previousPage}
            mark="‹"
            disabled={!table.getCanPreviousPage()}
            onClick={table.previousPage}
          />
          <PageButton
            label={labels.nextPage}
            mark="›"
            disabled={!table.getCanNextPage()}
            onClick={table.nextPage}
          />
          <PageButton
            label={labels.lastPage}
            mark="»"
            disabled={!table.getCanLastPage()}
            onClick={table.lastPage}
          />
        </nav>
      )}
    </div>
  );
}

const EMPTY_FILTERS: DataGridFilterValues = {};
const EMPTY_ERRORS: Readonly<Record<string, string>> = {};

/** The TanStack table behind the grid: sorting and paging are the caller's (manual). */
function useGridTable<TRow extends RowData>(props: DataGridProps<TRow>) {
  const { columns, rows, getRowId, sorting, onSortingChange } = props;
  const columnDefs = useMemo(() => {
    const helper = createColumnHelper<Features, TRow>();
    return columns.map(
      (column) =>
        helper.accessor(column.value, {
          id: column.id,
          header: column.header,
          cell: (context) =>
            column.render ? column.render(context.row.original) : context.getValue(),
          enableSorting: column.sortable ?? false,
          // Ascending first for every column; TanStack would guess from the first row otherwise.
          sortDescFirst: false,
        }),
      // accessor() types each column by its value type; the table takes them as one list.
    ) as unknown as ColumnDef<Features, TRow, unknown>[];
  }, [columns]);

  return useTable({
    features,
    columns: columnDefs,
    data: rows,
    getRowId: (row) => getRowId(row),
    manualSorting: true,
    manualPagination: true,
    enableSorting: onSortingChange !== undefined,
    enableMultiSort: false,
    ...(props.pagination === undefined ? {} : { rowCount: props.rowCount }),
    state: {
      sorting: sorting ?? [],
      ...(props.pagination === undefined ? {} : { pagination: props.pagination }),
    },
    onSortingChange: (updater: Updater<SortingState>) =>
      onSortingChange?.(functionalUpdate(updater, sorting ?? [])),
    ...(props.pagination === undefined
      ? {}
      : {
          onPaginationChange: (updater: Updater<PaginationState>) =>
            props.onPaginationChange(functionalUpdate(updater, props.pagination)),
        }),
  });
}

const ARIA_SORT = { asc: "ascending", desc: "descending" } as const;

function HeaderCell({
  title,
  sorted,
  onSort,
  numeric,
}: {
  title: ReactNode;
  sorted: false | "asc" | "desc";
  /** Absent for a column that cannot be sorted. */
  onSort: ((event: unknown) => void) | undefined;
  numeric: boolean;
}) {
  return (
    <th
      scope="col"
      aria-sort={sorted === false ? undefined : ARIA_SORT[sorted]}
      className={cn(
        "overflow-hidden whitespace-nowrap border-border-strong border-b bg-header font-semibold text-header-foreground",
        CELL,
        numeric ? "text-right" : "text-left",
      )}
    >
      {onSort ? (
        <button
          type="button"
          onClick={onSort}
          className={cn(
            "inline-flex max-w-full items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
            numeric && "flex-row-reverse",
          )}
        >
          <span className={numeric ? undefined : "truncate"}>{title}</span>
          <SortMark direction={sorted} />
        </button>
      ) : (
        title
      )}
    </th>
  );
}

function SortMark({ direction }: { direction: false | "asc" | "desc" }) {
  return (
    <span aria-hidden className={cn("text-[0.7em]", direction === false && "opacity-30")}>
      {direction === "desc" ? "▼" : "▲"}
    </span>
  );
}

function PageButton({
  label,
  mark,
  disabled,
  onClick,
}: {
  label: string;
  mark: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => onClick()}
      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "w-8")}
    >
      {mark}
    </button>
  );
}

// Stands in for the rows scrolled out of view, so the scrollbar matches the full list; nothing
// when there are none.
function PaddingRow({ height, columnCount }: { height: number; columnCount: number }) {
  if (height <= 0) return null;
  return (
    <tr aria-hidden>
      <td colSpan={columnCount} className="p-0" style={{ height }} />
    </tr>
  );
}

type GridRowProps<TRow extends RowData> = {
  row: Row<Features, TRow>;
  columnsById: ReadonlyMap<string, DataGridColumn<TRow>>;
  current: boolean;
  ariaRowIndex: number | undefined;
};

// Memoised: typing in a filter or scrolling re-renders the grid, but a row whose data and state
// did not change is skipped. TanStack keeps a row object stable while the data is.
const GridRow = memo(function GridRow<TRow extends RowData>({
  row,
  columnsById,
  current,
  ariaRowIndex,
}: GridRowProps<TRow>) {
  return (
    <tr
      data-row
      data-current={current || undefined}
      aria-rowindex={ariaRowIndex}
      aria-current={current || undefined}
      className={cn(
        current
          ? "bg-row-current text-row-current-foreground"
          : row.index % 2 === 1 && "bg-row-alt",
      )}
    >
      {row.getAllCells().map((cell) => {
        const column = columnsById.get(cell.column.id);
        const numeric = column?.numeric ?? false;
        const tone = column?.tone?.(row.original);
        return (
          <td
            key={cell.id}
            data-tone={tone}
            title={numeric ? column?.value(row.original) : undefined}
            className={cn(
              tableCellVariants({ tone, numeric }),
              "border-border border-b",
              numeric ? "overflow-hidden text-clip" : "truncate",
              CELL,
            )}
          >
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </td>
        );
      })}
    </tr>
  );
}) as <TRow extends RowData>(props: GridRowProps<TRow>) => ReactNode;

function sameRows(a: VisibleRows, b: VisibleRows): boolean {
  return (
    a.start === b.start &&
    a.end === b.end &&
    a.paddingTop === b.paddingTop &&
    a.paddingBottom === b.paddingBottom
  );
}

// Fixed-height row windowing. A scroll event re-renders the grid only when the rows in view
// change, not on every pixel.
function useRowWindow({
  enabled,
  rowCount,
  scrollRef,
  bodyRef,
}: {
  enabled: boolean;
  rowCount: number;
  scrollRef: RefObject<HTMLDivElement | null>;
  bodyRef: RefObject<HTMLTableSectionElement | null>;
}) {
  const [range, setRange] = useState<VisibleRows>(() => ({
    start: 0,
    end: Math.min(rowCount, FIRST_RENDER_ROWS),
    paddingTop: 0,
    paddingBottom: 0,
  }));

  const rowHeightRef = useRef(ESTIMATED_ROW_HEIGHT);

  const update = useCallback(() => {
    const scroll = scrollRef.current;
    const body = bodyRef.current;
    if (!enabled || scroll === null || body === null) return;
    // Measured, not assumed: the row height follows the density CSS. With no row on screen
    // (an empty grid), the last height measured still stands.
    const measured = body.querySelector("tr[data-row]")?.getBoundingClientRect().height ?? 0;
    if (measured > 0) rowHeightRef.current = measured;
    const next = visibleRows({
      rowCount,
      rowHeight: rowHeightRef.current,
      scrollTop: scroll.scrollTop,
      viewportHeight: scroll.clientHeight,
      bodyOffset: body.offsetTop,
      overscan: OVERSCAN_ROWS,
    });
    setRange((current) => (sameRows(current, next) ? current : next));
  }, [enabled, rowCount, scrollRef, bodyRef]);

  // Recompute when the row count changes, the scroll area is resized or the density changes.
  useLayoutEffect(() => {
    if (!enabled) return;
    update();
    const scroll = scrollRef.current;
    if (scroll === null) return;
    const observer = new ResizeObserver(update);
    observer.observe(scroll);
    const unsubscribe = subscribeToDensity(update);
    return () => {
      observer.disconnect();
      unsubscribe();
    };
  }, [enabled, update, scrollRef]);

  // The last window outlives a switch to unwindowed rendering; its padding must not.
  return { ...range, ...(enabled ? {} : { paddingTop: 0, paddingBottom: 0 }), update };
}

/**
 * Without a height the page scrolls, not the scroll area, and sticky positioning cannot hold the
 * header rows (header-shift.ts): they are moved with the page instead. Set on the element, not
 * through React, so scrolling never re-renders the grid.
 */
function useHeaderFollowsPage(
  enabled: boolean,
  scrollRef: RefObject<HTMLDivElement | null>,
  headRef: RefObject<HTMLTableSectionElement | null>,
) {
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const head = headRef.current;
    if (!enabled || scroll === null || head === null) return;
    const place = (event?: Event) => {
      // Only the page or an element around the grid moves it; the grid's own sideways scroll
      // and other scrolling elements do not, so they cost no layout.
      const target = event?.target;
      if (target instanceof Element && (target === scroll || !target.contains(scroll))) return;
      const shift = headerShift({
        areaTop: scroll.getBoundingClientRect().top + scroll.clientTop,
        areaHeight: scroll.clientHeight,
        headerHeight: head.offsetHeight,
      });
      head.style.transform = shift === 0 ? "" : `translateY(${shift}px)`;
    };
    place();
    // Captured: any scrolling ancestor moves the grid, not only the document.
    const options = { capture: true, passive: true } as const;
    document.addEventListener("scroll", place, options);
    window.addEventListener("resize", place);
    const observer = new ResizeObserver(() => place());
    observer.observe(scroll);
    return () => {
      document.removeEventListener("scroll", place, options);
      window.removeEventListener("resize", place);
      observer.disconnect();
      head.style.transform = "";
    };
  }, [enabled, scrollRef, headRef]);
}

const FILTER_CONTROL = "[data-grid-filter]";

function onFilterRowKeyDown(event: KeyboardEvent<HTMLTableRowElement>) {
  const target = event.target as HTMLElement;
  if (!target.matches(FILTER_CONTROL)) return;
  const input = target instanceof HTMLInputElement ? target : null;
  const step = filterArrowStep({
    key: event.key,
    modified: event.altKey || event.ctrlKey || event.metaKey || event.shiftKey,
    controlType: input?.type ?? "select",
    selectionStart: input === null ? null : input.selectionStart,
    selectionEnd: input === null ? null : input.selectionEnd,
    valueLength: input?.value.length ?? 0,
  });
  if (step === 0) return;
  const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(FILTER_CONTROL));
  const next = controls[controls.indexOf(target) + step];
  if (next === undefined) return;
  event.preventDefault();
  next.focus();
  if (next instanceof HTMLInputElement && next.type !== "date") {
    const caret = step === 1 ? 0 : next.value.length;
    next.setSelectionRange(caret, caret);
  }
}

type FilterRowProps<TRow> = {
  ariaRowIndex: number | undefined;
  columns: readonly DataGridColumn<TRow>[];
  values: DataGridFilterValues;
  errors: Readonly<Record<string, string>>;
  onChange: (columnId: string, value: DataGridFilterValue) => void;
  labels: DataGridLabels;
};

// Memoised: scrolling re-renders the grid, but the filter row only changes with its values,
// labels or the caller's onFiltersChange, so callers keep the latter two stable.
const FilterRow = memo(function FilterRow<TRow>({
  ariaRowIndex,
  columns,
  values,
  errors,
  onChange,
  labels,
}: FilterRowProps<TRow>) {
  const showing = columnsShowingErrors(columns, errors);
  return (
    <tr aria-rowindex={ariaRowIndex} onKeyDown={onFilterRowKeyDown}>
      {columns.map((column) => (
        <td
          key={column.id}
          className={cn(
            // Top-aligned: a refused filter's reason under its field makes the row taller.
            "border-border-strong border-b bg-background py-0.5 px-(--grid-cell-padding) align-top",
          )}
        >
          {column.filter !== undefined && (
            <FilterControl
              column={column}
              filter={column.filter}
              value={values[column.id]}
              error={errors[column.id]}
              errorShown={showing.has(column.id)}
              onChange={onChange}
              labels={labels}
            />
          )}
        </td>
      ))}
    </tr>
  );
}) as <TRow>(props: FilterRowProps<TRow>) => ReactNode;

/**
 * The columns that show their reason: the first one of each reason in the row. A shown reason
 * spills over its neighbours, so the same one shown again nearby would cover it.
 */
function columnsShowingErrors(
  columns: readonly { id: string }[],
  errors: Readonly<Record<string, string>>,
): ReadonlySet<string> {
  const shown = new Set<string>();
  const reasons = new Set<string>();
  for (const { id } of columns) {
    const reason = errors[id];
    if (reason === undefined || reasons.has(reason)) continue;
    reasons.add(reason);
    shown.add(id);
  }
  return shown;
}

const CONTROL = cn(
  "w-full min-w-0 rounded-sm border border-input bg-background px-1 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive aria-invalid:ring-destructive",
  CONTROL_SIZE,
);

function FilterControl<TRow>({
  column,
  filter,
  value,
  error,
  errorShown,
  onChange,
  labels,
}: {
  column: DataGridColumn<TRow>;
  filter: DataGridFilter;
  value: DataGridFilterValue | undefined;
  error: string | undefined;
  /** False: the reason is only said to screen readers, as a neighbour shows it. */
  errorShown: boolean;
  onChange: (columnId: string, value: DataGridFilterValue) => void;
  labels: DataGridLabels;
}) {
  const text = typeof value === "string" ? value : "";
  const set = (next: DataGridFilterValue) => onChange(column.id, next);
  const clearOnEscape = (event: KeyboardEvent<HTMLElement>, empty: DataGridFilterValue) => {
    if (event.key === "Escape") set(empty);
  };

  switch (filter.type) {
    case "oddsPrefix":
    case "odds":
    case "text":
      return (
        <TextFilter
          column={column}
          kind={filter.type}
          text={text}
          error={error}
          errorShown={errorShown}
          onChange={set}
          labels={labels}
        />
      );
    case "select":
      return (
        <select
          data-grid-filter
          aria-label={column.header}
          value={text}
          onChange={(event) => set(event.target.value)}
          onKeyDown={(event) => clearOnEscape(event, "")}
          className={CONTROL}
        >
          <option value="">{labels.selectAll}</option>
          {filter.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    case "dateRange":
      return (
        <DateRangeFilter
          column={column}
          range={dateRangeValue(value)}
          error={error}
          errorShown={errorShown}
          onChange={set}
          onKeyDown={(event) => clearOnEscape(event, EMPTY_DATE_RANGE)}
          labels={labels}
        />
      );
  }
}

/**
 * The caller's reason for refusing a filter, under its control. Wider than a narrow column, so it
 * reads in a line or two: it spills over the neighbouring filter cells, from the field's own edge
 * (the right one in a numeric column).
 */
function FilterError({
  id,
  message,
  numeric,
  shown,
}: {
  id: string;
  message: string;
  numeric: boolean;
  shown: boolean;
}) {
  if (!shown)
    return (
      <span id={id} className="sr-only">
        {message}
      </span>
    );
  return (
    <span className={cn("flex", numeric ? "justify-end" : "justify-start")}>
      <span
        id={id}
        data-slot="data-grid-filter-error"
        className="relative w-max max-w-60 shrink-0 whitespace-normal bg-background text-negative text-xs leading-tight"
      >
        {message}
      </span>
    </span>
  );
}

function DateRangeFilter<TRow>({
  column,
  range,
  error,
  errorShown,
  onChange,
  onKeyDown,
  labels,
}: {
  column: DataGridColumn<TRow>;
  range: DateRangeFilterValue;
  error: string | undefined;
  errorShown: boolean;
  onChange: (value: DateRangeFilterValue) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  labels: DataGridLabels;
}) {
  const errorId = useId();
  const invalid = error !== undefined;
  const common = {
    "data-grid-filter": true,
    type: "date",
    "aria-invalid": invalid || undefined,
    "aria-describedby": invalid ? errorId : undefined,
    "aria-errormessage": invalid ? errorId : undefined,
    onKeyDown,
    className: CONTROL,
  } as const;
  return (
    <>
      <div className="flex gap-0.5">
        <input
          {...common}
          aria-label={`${column.header}: ${labels.dateFrom}`}
          value={range.from}
          max={range.to || undefined}
          onChange={(event) => onChange({ ...range, from: event.target.value })}
        />
        <input
          {...common}
          aria-label={`${column.header}: ${labels.dateTo}`}
          value={range.to}
          min={range.from || undefined}
          onChange={(event) => onChange({ ...range, to: event.target.value })}
        />
      </div>
      {invalid && <FilterError id={errorId} message={error} numeric={false} shown={errorShown} />}
    </>
  );
}

function TextFilter<TRow>({
  column,
  kind,
  text,
  error,
  errorShown,
  onChange,
  labels,
}: {
  column: DataGridColumn<TRow>;
  /** Odds are typed as a decimal; an odds prefix is also checked as one. */
  kind: "oddsPrefix" | "odds" | "text";
  text: string;
  /** The caller's reason for refusing the value, shown under the field. */
  error: string | undefined;
  errorShown: boolean;
  onChange: (value: string) => void;
  labels: DataGridLabels;
}) {
  const errorId = useId();
  // An unreadable prefix is not applied (the caller ignores it); the field says why.
  const message =
    error ??
    (kind === "oddsPrefix" && parseOddsPrefix(text).kind === "invalid"
      ? labels.invalidOddsPrefix
      : undefined);
  const invalid = message !== undefined;
  const odds = kind !== "text";
  return (
    <>
      <input
        data-grid-filter
        type="text"
        inputMode={odds ? "decimal" : undefined}
        autoComplete="off"
        spellCheck={false}
        aria-label={column.header}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : undefined}
        aria-errormessage={invalid ? errorId : undefined}
        title={message}
        value={text}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onChange("");
        }}
        className={cn(CONTROL, column.numeric && "text-right")}
      />
      {/* The caller's reason is shown; the prefix one stays in the title, as it is long. */}
      {error !== undefined && (
        <FilterError
          id={errorId}
          message={error}
          numeric={column.numeric === true}
          shown={errorShown}
        />
      )}
      {error === undefined && invalid && (
        <span id={errorId} className="sr-only">
          {message}
        </span>
      )}
    </>
  );
}
