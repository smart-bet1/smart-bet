import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DataGrid, type DataGridCellTone, type DataGridLabels } from "./data-grid.tsx";
import { TableCell, tableCellVariants } from "./table.tsx";

const LABELS: DataGridLabels = {
  selectAll: "all",
  dateFrom: "from",
  dateTo: "to",
  invalidOddsPrefix: "invalid",
  empty: "empty",
  pagination: "pages",
  firstPage: "first",
  previousPage: "previous",
  nextPage: "next",
  lastPage: "last",
};

const TONES = {
  win: ["bg-win", "text-win-foreground", "font-bold"],
  positive: ["text-positive"],
  negative: ["text-negative"],
  "half-win": ["bg-half-win", "text-half-win-foreground", "decoration-dashed"],
  "half-loss": ["bg-half-loss", "text-half-loss-foreground", "decoration-dotted"],
  void: ["bg-void", "text-void-foreground", "italic"],
} satisfies Record<DataGridCellTone, string[]>;

describe.each(Object.entries(TONES))("%s cell tone", (key, classes) => {
  const tone = key as DataGridCellTone;

  it("renders in DataGrid, retaining the raw numeric value on the current row", () => {
    const html = renderToStaticMarkup(
      <DataGrid
        label="tones"
        labels={LABELS}
        columns={[
          {
            id: "odds",
            header: "odds",
            value: () => "2.10",
            numeric: true,
            tone: () => tone,
            width: 100,
          },
        ]}
        rows={[{ id: "example" }]}
        getRowId={(row) => row.id}
        currentRowId="example"
      />,
    );
    expect(html).toContain('aria-current="true"');
    expect(html).toContain(`data-tone="${tone}"`);
    expect(html).toContain('title="2.10"');
    expect(html).toContain(">2.10</td>");
    expect(html).toContain("text-right");
    for (const name of classes) expect(html).toContain(name);
  });

  it("is also available to the shared TableCell", () => {
    const html = renderToStaticMarkup(<TableCell tone={tone}>2.10</TableCell>);
    for (const name of classes) expect(html).toContain(name);
  });
});

it("leaves untoned cells without a background override", () => {
  expect(tableCellVariants()).not.toMatch(/\bbg-/);
});
