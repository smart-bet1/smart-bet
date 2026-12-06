"use client";

import { parseOddsPrefix } from "@smart-bet/analytics";
import {
  type ColumnDef,
  type ColumnFiltersState,
  columnFilteringFeature,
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
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  DEFAULT_DENSITY,
  type Density,
  readDensity,
  subscribeToDensity,
} from "../data-grid/density.ts";
import { visibleRows } from "../data-grid/visible-rows.ts";
import { cn } from "../lib/utils.ts";
import { buttonVariants } from "./button.tsx";
import { tableCellVariants } from "./table.tsx";

// The dense analysis grid of База, Линия дня and the admin area. It renders and reports state;
// sorting, filtering and paging the data is the caller's job (usually the API), so every state
// slice is controlled and the TanStack Table options are all manual.

export type DataGridSelectOption = { value: string; label: string };

/** How a column is filtered. The grid only collects the input; the caller applies it. */
export type DataGridFilter =
  /** Odds prefix: "2.1" means odds from 2.10 up to 2.19…; read it with parseOddsPrefix. */
  | { type: "oddsPrefix" }
  /** Text the value contains. */
  | { type: "text" }
  | { type: "select"; options: readonly DataGridSelectOption[] }
  /** Calendar dates as YYYY-MM-DD, both ends inclusive; an empty end is open. */
  | { type: "dateRange" };

export type DateRangeFilterValue = { from: string; to: string };
export type DataGridFilterValue = string | DateRangeFilterValue;
/** Filter values by column id. A column without a value is not filtered. */
export type DataGridFilterValues = Readonly<Record<string, DataGridFilterValue>>;
export type DataGridSorting = SortingState;
export type DataGridPagination = PaginationState;
export type DataGridCellTone = "win" | "positive" | "negative";

export type DataGridColumn<TRow> = {
  id: string;
  header: string;
  /** The cell's value as text: odds and amounts as decimal strings, never JS numbers. */
  value: (row: TRow) => string;
  /** Display of the cell; defaults to the value. */
  render?: (row: TRow) => ReactNode;
  /** Right-aligned tabular figures. */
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
  /** Shown on a filter input that cannot be read, e.g. odds prefix "2..1". */
  invalidFilter: string;
  /** Shown instead of rows when there are none. */
  empty: string;
  firstPage: string;
  previousPage: string;
  nextPage: string;
  lastPage: string;
};

export type DataGridProps<TRow extends RowData> = {
  /** Keep the array stable (module scope or useMemo): a new array rebuilds every column. */
  columns: readonly DataGridColumn<TRow>[];
  rows: readonly TRow[];
  getRowId: (row: TRow) => string;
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
  onFiltersChange?: (filters: DataGridFilterValues) => void;
  /** Server-side pages: the caller fetches the page and passes its rows. */
  pagination?: DataGridPagination;
  onPaginationChange?: (pagination: DataGridPagination) => void;
  /** Rows across all pages. */
  rowCount?: number;
  /** Text beside the page buttons, e.g. "Страница 2 из 40". */
  pageStatus?: ReactNode;
  /** Overrides the density stored on this device. */
  density?: Density;
  /** Render only the rows in view. Needs height. */
  virtualize?: boolean;
  /** Maximum height of the scroll area in px; the header stays in place as rows scroll. */
  height?: number;
  className?: string;
};

const features = tableFeatures({ rowSortingFeature, columnFilteringFeature, rowPaginationFeature });
type Features = typeof features;

// Fixed row heights per density: what windowing assumes before it measures a real row.
const DENSITY_STYLES = {
  compact: { cell: "h-7 px-1.5 text-xs", control: "h-6 text-xs", rowHeight: 28 },
  comfortable: { cell: "h-9 px-2 text-sm", control: "h-7 text-sm", rowHeight: 36 },
} as const;

const OVERSCAN_ROWS = 10;

function useDensity(override: Density | undefined): Density {
  // The server cannot see this device's choice; it renders the default until hydration.
  const stored = useSyncExternalStore(subscribeToDensity, readDensity, () => DEFAULT_DENSITY);
  return override ?? stored;
}

function isEmptyFilter(value: DataGridFilterValue | undefined): boolean {
  if (value === undefined) return true;
  return typeof value === "string" ? value === "" : value.from === "" && value.to === "";
}

function toColumnFilters(filters: DataGridFilterValues | undefined): ColumnFiltersState {
  return Object.entries(filters ?? {})
    .filter(([, value]) => !isEmptyFilter(value))
    .map(([id, value]) => ({ id, value }));
}

function fromColumnFilters(state: ColumnFiltersState): DataGridFilterValues {
  const values: Record<string, DataGridFilterValue> = {};
  for (const { id, value } of state) {
    if (typeof value === "string" || isDateRange(value)) {
      if (!isEmptyFilter(value)) values[id] = value;
    }
  }
  return values;
}

function isDateRange(value: unknown): value is DateRangeFilterValue {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as DateRangeFilterValue).from === "string" &&
    typeof (value as DateRangeFilterValue).to === "string"
  );
}

export function DataGrid<TRow extends RowData>({
  columns,
  rows,
  getRowId,
  labels,
  label,
  currentRowId,
  sorting,
  onSortingChange,
  filters,
  onFiltersChange,
  pagination,
  onPaginationChange,
  rowCount,
  pageStatus,
  density: densityOverride,
  virtualize = false,
  height,
  className,
}: DataGridProps<TRow>) {
  const density = useDensity(densityOverride);
  const styles = DENSITY_STYLES[density];

  const columnDefs = useMemo(() => {
    const helper = createColumnHelper<Features, TRow>();
    return columns.map(
      (column) =>
        helper.accessor(column.value, {
          id: column.id,
          header: column.header,
          cell: (context) => column.render?.(context.row.original) ?? context.getValue(),
          enableSorting: column.sortable ?? false,
          // Ascending first for every column; TanStack would guess from the first row otherwise.
          sortDescFirst: false,
          enableColumnFilter: column.filter !== undefined,
        }),
      // accessor() types each column by its value type; the table takes them as one list.
    ) as unknown as ColumnDef<Features, TRow, unknown>[];
  }, [columns]);

  const columnFilters = useMemo(() => toColumnFilters(filters), [filters]);

  const table = useTable({
    features,
    columns: columnDefs,
    data: rows,
    getRowId: (row) => getRowId(row),
    manualSorting: true,
    manualFiltering: true,
    manualPagination: true,
    enableSorting: onSortingChange !== undefined,
    enableMultiSort: false,
    ...(rowCount === undefined ? {} : { rowCount }),
    state: {
      sorting: sorting ?? [],
      columnFilters,
      ...(pagination === undefined ? {} : { pagination }),
    },
    onSortingChange: (updater: Updater<SortingState>) =>
      onSortingChange?.(functionalUpdate(updater, sorting ?? [])),
    onColumnFiltersChange: (updater: Updater<ColumnFiltersState>) =>
      onFiltersChange?.(fromColumnFilters(functionalUpdate(updater, columnFilters))),
    ...(pagination === undefined
      ? {}
      : {
          onPaginationChange: (updater: Updater<PaginationState>) =>
            onPaginationChange?.(functionalUpdate(updater, pagination)),
        }),
  });

  const columnsById = useMemo(
    () => new Map(columns.map((column) => [column.id, column])),
    [columns],
  );
  const headers = table.getHeaderGroups()[0]?.headers ?? [];
  const tableRows = table.getRowModel().rows;
  const showFilters = onFiltersChange !== undefined && columns.some((c) => c.filter);
  // With windowing, screen readers learn the full row count and each row's place from aria-row*.
  const headerRows = showFilters ? 2 : 1;

  const scrollRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const rowWindow = useRowWindow({
    enabled: virtualize,
    rowCount: tableRows.length,
    estimatedRowHeight: styles.rowHeight,
    scrollRef,
    bodyRef,
  });
  const shownRows = virtualize ? tableRows.slice(rowWindow.start, rowWindow.end) : tableRows;
  const totalWidth = columns.reduce((sum, column) => sum + column.width, 0);

  return (
    <div data-slot="data-grid" data-density={density} className={cn("flex flex-col", className)}>
      <div
        ref={scrollRef}
        onScroll={virtualize ? rowWindow.onScroll : undefined}
        className="relative overflow-auto rounded-md border border-border"
        style={height === undefined ? undefined : { maxHeight: height }}
      >
        <table
          aria-label={label}
          aria-rowcount={virtualize ? tableRows.length + headerRows : undefined}
          className="table-fixed border-separate border-spacing-0 tabular-nums"
          style={{ width: totalWidth, minWidth: "100%" }}
        >
          <colgroup>
            {columns.map((column) => (
              <col key={column.id} style={{ width: column.width }} />
            ))}
          </colgroup>
          <thead className="sticky top-0 z-10">
            <tr aria-rowindex={virtualize ? 1 : undefined}>
              {headers.map((header) => {
                const column = columnsById.get(header.column.id);
                const sorted = header.column.getIsSorted();
                const canSort = header.column.getCanSort();
                return (
                  <th
                    key={header.id}
                    scope="col"
                    aria-sort={
                      sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined
                    }
                    className={cn(
                      "truncate border-border-strong border-b bg-header font-semibold text-header-foreground",
                      styles.cell,
                      column?.numeric ? "text-right" : "text-left",
                    )}
                  >
                    {canSort ? (
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className={cn(
                          "inline-flex max-w-full items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          column?.numeric && "flex-row-reverse",
                        )}
                      >
                        <span className="truncate">
                          {flexRender(header.column.columnDef.header, header.getContext())}
                        </span>
                        <SortMark direction={sorted} />
                      </button>
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                  </th>
                );
              })}
            </tr>
            {showFilters && (
              <FilterRow
                ariaRowIndex={virtualize ? 2 : undefined}
                columns={columns}
                values={filters ?? {}}
                onChange={(id, value) =>
                  table.getColumn(id)?.setFilterValue(isEmptyFilter(value) ? undefined : value)
                }
                labels={labels}
                controlClass={styles.control}
                cellClass={styles.cell}
              />
            )}
          </thead>
          <tbody ref={bodyRef}>
            {virtualize && rowWindow.paddingTop > 0 && (
              <tr aria-hidden style={{ height: rowWindow.paddingTop }} />
            )}
            {shownRows.map((row) => (
              <GridRow
                key={row.id}
                row={row}
                columnsById={columnsById}
                current={row.id === currentRowId}
                cellClass={styles.cell}
                ariaRowIndex={virtualize ? row.index + headerRows + 1 : undefined}
              />
            ))}
            {virtualize && rowWindow.paddingBottom > 0 && (
              <tr aria-hidden style={{ height: rowWindow.paddingBottom }} />
            )}
            {tableRows.length === 0 && (
              <tr>
                <td
                  colSpan={columns.length}
                  className={cn("text-center text-muted-foreground", styles.cell)}
                >
                  {labels.empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {pagination !== undefined && (
        <nav className="flex items-center justify-end gap-1 pt-2 text-sm">
          {pageStatus !== undefined && (
            <span className="mr-2 text-muted-foreground">{pageStatus}</span>
          )}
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

type GridRowProps<TRow extends RowData> = {
  row: Row<Features, TRow>;
  columnsById: ReadonlyMap<string, DataGridColumn<TRow>>;
  current: boolean;
  cellClass: string;
  ariaRowIndex: number | undefined;
};

// Memoised: typing in a filter or scrolling re-renders the grid, but a row whose data, state and
// density did not change is skipped. TanStack keeps a row object stable while the data is.
const GridRow = memo(function GridRow<TRow extends RowData>({
  row,
  columnsById,
  current,
  cellClass,
  ariaRowIndex,
}: GridRowProps<TRow>) {
  return (
    <tr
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
        const tone = column?.tone?.(row.original);
        return (
          <td
            key={cell.id}
            className={cn(
              tableCellVariants({ tone, numeric: column?.numeric ?? false }),
              "truncate border-border border-b",
              cellClass,
            )}
          >
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </td>
        );
      })}
    </tr>
  );
}) as <TRow extends RowData>(props: GridRowProps<TRow>) => ReactNode;

function useRowWindow({
  enabled,
  rowCount,
  estimatedRowHeight,
  scrollRef,
  bodyRef,
}: {
  enabled: boolean;
  rowCount: number;
  estimatedRowHeight: number;
  scrollRef: RefObject<HTMLDivElement | null>;
  bodyRef: RefObject<HTMLTableSectionElement | null>;
}) {
  const [viewport, setViewport] = useState({ scrollTop: 0, height: 0, bodyOffset: 0 });
  const [rowHeight, setRowHeight] = useState(estimatedRowHeight);

  const measure = useCallback(() => {
    const scroll = scrollRef.current;
    const body = bodyRef.current;
    if (scroll === null || body === null) return;
    setViewport({
      scrollTop: scroll.scrollTop,
      height: scroll.clientHeight,
      bodyOffset: body.offsetTop,
    });
  }, [scrollRef, bodyRef]);

  // Re-measure when density changes the row height, or the container is resized.
  useLayoutEffect(() => {
    if (!enabled) return;
    setRowHeight(estimatedRowHeight);
    const firstRow = bodyRef.current?.querySelector<HTMLElement>("tr:not([aria-hidden])");
    const measured = firstRow?.getBoundingClientRect().height;
    if (measured !== undefined && measured > 0) setRowHeight(measured);
    measure();
    const scroll = scrollRef.current;
    if (scroll === null) return;
    const observer = new ResizeObserver(measure);
    observer.observe(scroll);
    return () => observer.disconnect();
  }, [enabled, estimatedRowHeight, measure, bodyRef, scrollRef]);

  const range = visibleRows({
    rowCount,
    rowHeight,
    scrollTop: viewport.scrollTop,
    // Before the first measurement, assume a screenful so the first paint is not empty.
    viewportHeight: viewport.height || 1000,
    bodyOffset: viewport.bodyOffset,
    overscan: OVERSCAN_ROWS,
  });
  return { ...range, onScroll: measure };
}

const FILTER_CONTROL = "[data-grid-filter]";

// Arrow keys leave a text filter at its edge for the next or previous filter, like cells in a
// spreadsheet. Date inputs keep their arrows for moving between day, month and year.
function onFilterRowKeyDown(event: KeyboardEvent<HTMLTableRowElement>) {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
  const target = event.target as HTMLElement;
  if (!target.matches(FILTER_CONTROL)) return;
  const forward = event.key === "ArrowRight";
  if (target instanceof HTMLInputElement) {
    if (target.type === "date") return;
    const { selectionStart, selectionEnd, value } = target;
    if (selectionStart !== selectionEnd) return;
    if (forward ? selectionEnd !== value.length : selectionStart !== 0) return;
  }
  const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(FILTER_CONTROL));
  const next = controls[controls.indexOf(target) + (forward ? 1 : -1)];
  if (next === undefined) return;
  event.preventDefault();
  next.focus();
  if (next instanceof HTMLInputElement && next.type !== "date") {
    const caret = forward ? 0 : next.value.length;
    next.setSelectionRange(caret, caret);
  }
}

type FilterRowProps<TRow extends RowData> = {
  ariaRowIndex: number | undefined;
  columns: readonly DataGridColumn<TRow>[];
  values: DataGridFilterValues;
  onChange: (columnId: string, value: DataGridFilterValue) => void;
  labels: DataGridLabels;
  controlClass: string;
  cellClass: string;
};

function FilterRow<TRow extends RowData>({
  ariaRowIndex,
  columns,
  values,
  onChange,
  labels,
  controlClass,
  cellClass,
}: FilterRowProps<TRow>) {
  return (
    <tr aria-rowindex={ariaRowIndex} onKeyDown={onFilterRowKeyDown}>
      {columns.map((column) => (
        <td
          key={column.id}
          className={cn("border-border-strong border-b bg-background py-0.5", cellClass, "h-auto")}
        >
          {column.filter !== undefined && (
            <FilterControl
              column={column}
              filter={column.filter}
              value={values[column.id]}
              onChange={(value) => onChange(column.id, value)}
              labels={labels}
              controlClass={controlClass}
            />
          )}
        </td>
      ))}
    </tr>
  );
}

const CONTROL =
  "w-full min-w-0 rounded-sm border border-input bg-background px-1 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive aria-invalid:ring-destructive";

function FilterControl<TRow extends RowData>({
  column,
  filter,
  value,
  onChange,
  labels,
  controlClass,
}: {
  column: DataGridColumn<TRow>;
  filter: DataGridFilter;
  value: DataGridFilterValue | undefined;
  onChange: (value: DataGridFilterValue) => void;
  labels: DataGridLabels;
  controlClass: string;
}) {
  const text = typeof value === "string" ? value : "";
  const clearOnEscape = (event: KeyboardEvent<HTMLElement>, empty: DataGridFilterValue) => {
    if (event.key === "Escape") onChange(empty);
  };

  switch (filter.type) {
    case "oddsPrefix":
    case "text": {
      const invalid = filter.type === "oddsPrefix" && parseOddsPrefix(text).kind === "invalid";
      return (
        <input
          data-grid-filter
          type="text"
          inputMode={filter.type === "oddsPrefix" ? "decimal" : undefined}
          autoComplete="off"
          spellCheck={false}
          aria-label={column.header}
          aria-invalid={invalid || undefined}
          title={invalid ? labels.invalidFilter : undefined}
          value={text}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => clearOnEscape(event, "")}
          className={cn(CONTROL, controlClass, column.numeric && "text-right")}
        />
      );
    }
    case "select":
      return (
        <select
          data-grid-filter
          aria-label={column.header}
          value={text}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => clearOnEscape(event, "")}
          className={cn(CONTROL, controlClass)}
        >
          <option value="">{labels.selectAll}</option>
          {filter.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    case "dateRange": {
      const range = isDateRange(value) ? value : { from: "", to: "" };
      const empty = { from: "", to: "" };
      return (
        <div className="flex gap-0.5">
          <input
            data-grid-filter
            type="date"
            aria-label={`${column.header}: ${labels.dateFrom}`}
            value={range.from}
            max={range.to || undefined}
            onChange={(event) => onChange({ ...range, from: event.target.value })}
            onKeyDown={(event) => clearOnEscape(event, empty)}
            className={cn(CONTROL, controlClass)}
          />
          <input
            data-grid-filter
            type="date"
            aria-label={`${column.header}: ${labels.dateTo}`}
            value={range.to}
            min={range.from || undefined}
            onChange={(event) => onChange({ ...range, to: event.target.value })}
            onKeyDown={(event) => clearOnEscape(event, empty)}
            className={cn(CONTROL, controlClass)}
          />
        </div>
      );
    }
  }
}
