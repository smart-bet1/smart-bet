// Row windowing for the data grid. Rows have one fixed height per density, so the rows in view
// follow from the scroll position alone, without measuring each row.

export type VisibleRowsInput = {
  rowCount: number;
  /** Height of one body row in px. */
  rowHeight: number;
  /** Scroll offset of the scroll container in px. */
  scrollTop: number;
  /** Visible height of the scroll container in px. */
  viewportHeight: number;
  /** Distance from the top of the scrollable content to the first body row (the header) in px. */
  bodyOffset: number;
  /** Rows rendered beyond each edge of the viewport, so fast scrolling shows no blank gap. */
  overscan: number;
};

/** Rows [start, end) to render, plus the blank space above and below them in px. */
export type VisibleRows = { start: number; end: number; paddingTop: number; paddingBottom: number };

export function visibleRows(input: VisibleRowsInput): VisibleRows {
  const { rowCount, rowHeight, scrollTop, viewportHeight, bodyOffset, overscan } = input;
  if (rowCount === 0 || rowHeight <= 0) {
    return { start: 0, end: rowCount, paddingTop: 0, paddingBottom: 0 };
  }
  const top = Math.max(0, scrollTop - bodyOffset);
  const first = Math.floor(top / rowHeight);
  const last = Math.ceil((top + Math.max(0, viewportHeight)) / rowHeight);
  const start = Math.min(rowCount, Math.max(0, first - overscan));
  const end = Math.min(rowCount, Math.max(start, last + overscan));
  return {
    start,
    end,
    paddingTop: start * rowHeight,
    paddingBottom: (rowCount - end) * rowHeight,
  };
}
