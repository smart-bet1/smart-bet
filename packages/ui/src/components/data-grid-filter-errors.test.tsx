import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DataGrid, type DataGridColumn, type DataGridLabels } from "./data-grid.tsx";

const LABELS: DataGridLabels = {
  selectAll: "all",
  dateFrom: "from",
  dateTo: "to",
  invalidOddsPrefix: "bad prefix",
  empty: "empty",
  pagination: "pages",
  firstPage: "first",
  previousPage: "previous",
  nextPage: "next",
  lastPage: "last",
};

const COLUMNS: DataGridColumn<{ id: string }>[] = [
  {
    id: "home",
    header: "П1",
    value: () => "2.1",
    numeric: true,
    filter: { type: "odds" },
    width: 76,
  },
  {
    id: "draw",
    header: "X",
    value: () => "3.4",
    numeric: true,
    filter: { type: "odds" },
    width: 76,
  },
];

const render = (filterErrors?: Record<string, string>) =>
  renderToStaticMarkup(
    <DataGrid
      label="grid"
      labels={LABELS}
      columns={COLUMNS}
      rows={[]}
      getRowId={(row) => row.id}
      // Neither value would pass as an odds prefix; an exact odds filter does not check it.
      filters={{ home: "2..1", draw: "2,1" }}
      onFiltersChange={() => {}}
      {...(filterErrors ? { filterErrors } : {})}
    />,
  );

describe("an odds filter", () => {
  it("keeps the value as typed and is not checked by the grid", () => {
    const html = render();
    expect(html).toContain('value="2..1"');
    expect(html).toContain('value="2,1"');
    expect(html).toContain('inputMode="decimal"');
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).not.toContain("bad prefix");
  });

  it("shows the caller's reason under the refused column only", () => {
    const html = render({ home: "Enter odds above 1" });
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(1);
    expect(html).toContain("Enter odds above 1");
    expect(html).toMatch(/aria-label="П1" aria-invalid="true"/);
  });

  it("shows a reason two neighbouring columns share once, and says it for both", () => {
    const html = render({ home: "Enter odds above 1", draw: "Enter odds above 1" });
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(2);
    expect(html.match(/data-slot="data-grid-filter-error"/g)).toHaveLength(1);
    expect(html.match(/<span[^>]*class="sr-only"[^>]*>Enter odds above 1</g)).toHaveLength(1);
  });

  it("shows a reason once per row, also for columns apart", () => {
    const html = renderToStaticMarkup(
      <DataGrid
        label="grid"
        labels={LABELS}
        columns={[...COLUMNS, { ...COLUMNS[0], id: "away", header: "П2" } as (typeof COLUMNS)[0]]}
        rows={[]}
        getRowId={(row) => row.id}
        filters={{ home: "abc", draw: "", away: "abc" }}
        filterErrors={{ home: "Enter odds above 1", away: "Enter odds above 1" }}
        onFiltersChange={() => {}}
      />,
    );
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(2);
    expect(html.match(/data-slot="data-grid-filter-error"/g)).toHaveLength(1);
  });

  it("shows different reasons of neighbouring columns each", () => {
    const html = render({ home: "Enter odds above 1", draw: "Too many decimals" });
    expect(html.match(/data-slot="data-grid-filter-error"/g)).toHaveLength(2);
  });
});

describe("a date range filter", () => {
  it("marks both fields and shows the caller's reason under them", () => {
    const html = renderToStaticMarkup(
      <DataGrid
        label="grid"
        labels={LABELS}
        columns={[
          {
            id: "kickoff",
            header: "Kickoff",
            value: () => "",
            filter: { type: "dateRange" },
            width: 232,
          },
        ]}
        rows={[]}
        getRowId={(row: { id: string }) => row.id}
        filters={{ kickoff: { from: "2025-03-09", to: "2025-03-08" } }}
        filterErrors={{ kickoff: "From must not be after to" }}
        onFiltersChange={() => {}}
      />,
    );
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(2);
    expect(html).toContain("From must not be after to");
  });
});
