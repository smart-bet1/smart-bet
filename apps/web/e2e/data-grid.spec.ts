import { expect, type Locator, type Page, test } from "@playwright/test";
import { gotoHydrated, ru } from "./support.ts";

// The 1,000-row data grid on /dev/ui/grid?perf=virtual, with row windowing: only the rows in
// view are in the DOM, which keeps each test fast in every engine. The demo rows are seeded, but
// the tests assert properties (every row matches, the order holds), not particular values.

const PAGE = "/dev/ui/grid?perf=virtual";
const ROW_COUNT = 1000;
// The header row and the filter row; aria-rowcount and aria-rowindex count them.
const HEADER_ROWS = 2;
const t = ru.DevUiGridPage;

function grid(page: Page): Locator {
  return page.getByRole("table", { name: t.gridLabel });
}

function dataRows(table: Locator): Locator {
  return table.locator("tbody tr[data-row]");
}

/** Raw values of a column in the rendered rows: a numeric cell's title holds its value. */
async function columnValues(table: Locator, header: string): Promise<string[]> {
  const index = await table
    .getByRole("columnheader", { name: header, exact: true })
    .evaluate((th) => (th as HTMLTableCellElement).cellIndex);
  return dataRows(table).evaluateAll(
    (rows, i) =>
      rows.map((row) => {
        const cell = (row as HTMLTableRowElement).cells[i] as HTMLTableCellElement;
        return cell.title || (cell.textContent ?? "");
      }),
    index,
  );
}

/** Waits until the grid holds `count` rows in all and every one of them is rendered. */
async function expectAllRowsRendered(table: Locator, count: number): Promise<void> {
  await expect(table).toHaveAttribute("aria-rowcount", String(count + HEADER_ROWS));
  await expect(dataRows(table)).toHaveCount(count);
}

async function scrollTo(table: Locator, where: "top" | "bottom"): Promise<void> {
  await table
    .locator("xpath=..")
    .evaluate(
      (element, to) => element.scrollTo({ top: to === "top" ? 0 : element.scrollHeight }),
      where,
    );
  const edge = where === "top" ? dataRows(table).first() : dataRows(table).last();
  const index = where === "top" ? HEADER_ROWS + 1 : HEADER_ROWS + ROW_COUNT;
  await expect(edge).toHaveAttribute("aria-rowindex", String(index));
}

const inOrder = (values: number[], dir: 1 | -1) =>
  values.slice(1).every((value, i) => ((values[i] ?? value) - value) * dir <= 0);

test.describe("filters, sorting and density", () => {
  test.beforeEach(async ({ page }) => {
    await gotoHydrated(page, PAGE);
    await expect(grid(page)).toHaveAttribute("aria-rowcount", String(ROW_COUNT + HEADER_ROWS));
  });

  test("an odds prefix filter and a select filter keep only matching rows", async ({ page }) => {
    const table = grid(page);
    const win1 = table.getByRole("textbox", { name: t.columns.win1, exact: true });
    const total = async () => Number(await table.getAttribute("aria-rowcount")) - HEADER_ROWS;

    // "2.1" keeps odds from 2.1 up to, not including, 2.2. So few rows match that all render.
    await win1.fill("2.1");
    await expect(table).not.toHaveAttribute("aria-rowcount", String(ROW_COUNT + HEADER_ROWS));
    const matching = await total();
    expect(matching).toBeGreaterThan(0);
    await expectAllRowsRendered(table, matching);
    for (const value of await columnValues(table, t.columns.win1)) {
      expect(value).toMatch(/^2\.1\d*$/);
    }

    const league = table.getByRole("combobox", { name: t.columns.league });
    await league.selectOption("eng");
    await expect(table).not.toHaveAttribute("aria-rowcount", String(matching + HEADER_ROWS));
    const inLeague = await total();
    expect(inLeague).toBeGreaterThan(0);
    await expectAllRowsRendered(table, inLeague);
    for (const value of await columnValues(table, t.columns.league)) {
      expect(value).toBe(t.leagues.eng);
    }
    for (const value of await columnValues(table, t.columns.win1)) {
      expect(value).toMatch(/^2\.1\d*$/);
    }

    // Escape clears a filter.
    await league.press("Escape");
    await expect(league).toHaveValue("");
    await expectAllRowsRendered(table, matching);

    // An unreadable prefix is marked and not applied.
    await win1.fill("2..1");
    await expect(win1).toHaveAttribute("aria-invalid", "true");
    await expect(table).toHaveAttribute("aria-rowcount", String(ROW_COUNT + HEADER_ROWS));
  });

  test("a column sorts ascending, then descending", async ({ page }) => {
    const table = grid(page);
    const header = table.getByRole("columnheader", { name: t.columns.win1, exact: true });
    const shown = async () => (await columnValues(table, t.columns.win1)).map(Number);

    // The rows at the top and at the bottom of the list are each in order, and the top ones
    // come first. Unsorted, the seeded odds fail all three.
    await header.getByRole("button").click();
    await expect(header).toHaveAttribute("aria-sort", "ascending");
    const top = await shown();
    await scrollTo(table, "bottom");
    const bottom = await shown();
    expect(inOrder(top, 1), `top rows ${top}`).toBe(true);
    expect(inOrder(bottom, 1), `bottom rows ${bottom}`).toBe(true);
    expect(top.at(-1)).toBeLessThanOrEqual(bottom[0] ?? Number.NaN);
    expect(top[0]).toBeLessThan(bottom.at(-1) ?? Number.NaN);

    await scrollTo(table, "top");
    await header.getByRole("button").click();
    await expect(header).toHaveAttribute("aria-sort", "descending");
    await expect.poll(async () => (await shown())[0]).toBe(bottom.at(-1));
    const first = await shown();
    expect(inOrder(first, -1), `top rows ${first}`).toBe(true);
    await scrollTo(table, "bottom");
    expect((await shown()).at(-1)).toBe(top[0]);
  });

  test("the density toggle switches row height and is remembered", async ({ page }) => {
    const density = page.getByRole("group", { name: ru.DataGrid.density.label });
    const compact = density.getByRole("button", { name: ru.DataGrid.density.compact });
    const comfortable = density.getByRole("button", { name: ru.DataGrid.density.comfortable });
    const firstRow = dataRows(grid(page)).first();
    const rowHeight = async () => (await firstRow.boundingBox())?.height ?? 0;

    // Compact by default.
    await expect(compact).toHaveAttribute("aria-pressed", "true");
    const compactHeight = await rowHeight();
    expect(compactHeight).toBeGreaterThan(0);

    await comfortable.click();
    await expect(comfortable).toHaveAttribute("aria-pressed", "true");
    await expect(compact).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("html")).toHaveAttribute("data-grid-density", "comfortable");
    await expect.poll(rowHeight).toBeGreaterThan(compactHeight);

    await gotoHydrated(page, PAGE);
    await expect(comfortable).toHaveAttribute("aria-pressed", "true");
    await expect.poll(rowHeight).toBeGreaterThan(compactHeight);
  });
});

/**
 * Layout faults of the virtualised grid at its current scroll position; empty when it is right:
 * the header sticks to the top, a rendered row sits right under it, every rendered row is where
 * its index puts it (so the padding rows stand in for the others exactly), and body cells line
 * up with the header cells.
 */
function layoutFaults(table: Locator): Promise<string[]> {
  return table.evaluate((element) => {
    const faults: string[] = [];
    const near = (a: number, b: number) => Math.abs(a - b) <= 1;
    const scroll = element.parentElement as HTMLElement;
    const view = scroll.getBoundingClientRect();
    const head = (element.querySelector("thead") as HTMLElement).getBoundingClientRect();
    const body = (element.querySelector("tbody") as HTMLElement).getBoundingClientRect();
    const rows = Array.from(element.querySelectorAll<HTMLElement>("tbody tr[data-row]"));
    if (rows.length === 0) return ["no rows rendered"];

    if (!near(head.top, view.top + scroll.clientTop)) {
      faults.push(`header top ${head.top}, scroll area top ${view.top + scroll.clientTop}`);
    }
    const under = document.elementFromPoint(view.left + scroll.clientLeft + 4, head.bottom + 2);
    if (under === null || under.closest("tr[data-row]") === null) {
      faults.push("no rendered row right under the header");
    }

    const rowHeight = (rows[0] as HTMLElement).getBoundingClientRect().height;
    const headerRows = element.querySelectorAll("thead tr").length;
    for (const row of rows) {
      const index = Number(row.getAttribute("aria-rowindex")) - headerRows - 1;
      const expected = body.top + index * rowHeight;
      const top = row.getBoundingClientRect().top;
      if (!near(top, expected)) {
        faults.push(`row ${index} at ${top}, expected ${expected}`);
        break;
      }
    }

    const headerCells = Array.from(element.querySelectorAll("thead tr:first-child th"));
    const visible = rows.find((row) => row.getBoundingClientRect().top >= head.bottom - 1);
    const cells = Array.from(visible?.children ?? []);
    if (cells.length !== headerCells.length) faults.push("row and header cell counts differ");
    headerCells.forEach((th, i) => {
      const a = th.getBoundingClientRect();
      const b = cells[i]?.getBoundingClientRect();
      if (b === undefined || !near(a.left, b.left) || !near(a.width, b.width)) {
        faults.push(`column ${i} header ${a.left}+${a.width}, cell ${b?.left}+${b?.width}`);
      }
    });
    return faults;
  });
}

test("virtualised rows keep the scroll height and stay aligned with the header", async ({
  page,
}) => {
  await gotoHydrated(page, PAGE);
  await expect(page.getByRole("checkbox", { name: t.virtualize })).toBeChecked();
  const table = grid(page);
  const scroll = table.locator("xpath=..");
  // Header row, filter row and every data row, though only a window of them is rendered.
  await expect(table).toHaveAttribute("aria-rowcount", String(ROW_COUNT + HEADER_ROWS));
  await expect.poll(() => dataRows(table).count()).toBeLessThan(ROW_COUNT / 4);
  await expect.poll(() => layoutFaults(table)).toEqual([]);

  const metrics = () =>
    scroll.evaluate((element) => ({
      scrollHeight: element.scrollHeight,
      header: (element.querySelector("thead") as HTMLElement).getBoundingClientRect().height,
      row: (element.querySelector("tbody tr[data-row]") as HTMLElement).getBoundingClientRect()
        .height,
    }));
  const initial = await metrics();
  // The padding rows make the scroll area as tall as if every row were rendered.
  expect(Math.abs(initial.scrollHeight - (initial.header + ROW_COUNT * initial.row))).toBeLessThan(
    3,
  );

  for (const [top, left] of [
    [0.5, 0],
    [1, 0],
    [0.3, 400],
    [0, 0],
  ] as const) {
    await scroll.evaluate(
      (element, [y, x]) => element.scrollTo({ top: y * element.scrollHeight, left: x }),
      [top, left] as const,
    );
    await expect.poll(() => layoutFaults(table)).toEqual([]);
    expect((await metrics()).scrollHeight).toBe(initial.scrollHeight);
    expect(await dataRows(table).count()).toBeLessThan(ROW_COUNT / 4);
  }
});
