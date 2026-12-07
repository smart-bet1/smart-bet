import { expect, type Locator, type Page, test } from "@playwright/test";
import { gotoHydrated, ru } from "./support.ts";

// The data grid on /dev/ui/grid. ?perf=plain renders only the 1,000-row grid with every row in
// the DOM, ?perf=virtual the same grid with row windowing. The demo rows are seeded, but the
// tests assert properties (every row matches, the order holds), not particular values.

const ROW_COUNT = 1000;
const t = ru.DevUiGridPage;

function grid(page: Page): Locator {
  return page.getByRole("table", { name: t.gridLabel });
}

function dataRows(table: Locator): Locator {
  return table.locator("tbody tr[data-row]");
}

/** Raw cell values of a column: a numeric cell's title holds its value, others their text. */
function columnValues(table: Locator, header: string): Promise<string[]> {
  return table.evaluate((element, name) => {
    const headers = Array.from(element.querySelectorAll("thead tr:first-child th"));
    const index = headers.findIndex((th) => th.textContent?.replace(/[▲▼]/g, "").trim() === name);
    if (index === -1) throw new Error(`No column "${name}"`);
    return Array.from(element.querySelectorAll("tbody tr[data-row]"), (row) => {
      const cell = row.children[index] as HTMLElement;
      return cell.title || (cell.textContent ?? "");
    });
  }, header);
}

test.describe("filters, sorting and density", () => {
  test.beforeEach(async ({ page }) => {
    await gotoHydrated(page, "/dev/ui/grid?perf=plain");
    await expect(dataRows(grid(page))).toHaveCount(ROW_COUNT);
  });

  test("an odds prefix filter and a select filter keep only matching rows", async ({ page }) => {
    const table = grid(page);
    const win1 = table.getByRole("textbox", { name: t.columns.win1, exact: true });

    // "2.1" keeps odds from 2.1 up to, not including, 2.2.
    await win1.fill("2.1");
    await expect(dataRows(table)).not.toHaveCount(ROW_COUNT);
    const odds = await columnValues(table, t.columns.win1);
    expect(odds.length).toBeGreaterThan(0);
    for (const value of odds) expect(value).toMatch(/^2\.1\d*$/);

    const league = table.getByRole("combobox", { name: t.columns.league });
    await league.selectOption("eng");
    await expect(dataRows(table)).not.toHaveCount(odds.length);
    const leagues = await columnValues(table, t.columns.league);
    expect(leagues.length).toBeGreaterThan(0);
    for (const value of leagues) expect(value).toBe(t.leagues.eng);
    for (const value of await columnValues(table, t.columns.win1)) {
      expect(value).toMatch(/^2\.1\d*$/);
    }

    // Escape clears a filter.
    await league.press("Escape");
    await expect(league).toHaveValue("");
    await expect(dataRows(table)).toHaveCount(odds.length);

    // An unreadable prefix is marked and not applied.
    await win1.fill("2..1");
    await expect(win1).toHaveAttribute("aria-invalid", "true");
    await expect(dataRows(table)).toHaveCount(ROW_COUNT);
  });

  test("a column sorts ascending, then descending", async ({ page }) => {
    const table = grid(page);
    const header = table.getByRole("columnheader", { name: t.columns.win1, exact: true });
    const asNumbers = async () => (await columnValues(table, t.columns.win1)).map(Number);

    await header.getByRole("button").click();
    await expect(header).toHaveAttribute("aria-sort", "ascending");
    const ascending = await asNumbers();
    expect(ascending).toHaveLength(ROW_COUNT);
    expect(ascending).toEqual([...ascending].sort((a, b) => a - b));
    expect(ascending[0]).toBeLessThan(ascending.at(-1) ?? 0);

    await header.getByRole("button").click();
    await expect(header).toHaveAttribute("aria-sort", "descending");
    const descending = await asNumbers();
    expect(descending).toEqual([...ascending].sort((a, b) => b - a));
    expect(descending[0]).toBeGreaterThan(descending.at(-1) ?? 0);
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

    await gotoHydrated(page, "/dev/ui/grid?perf=plain");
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
  await gotoHydrated(page, "/dev/ui/grid?perf=virtual");
  await expect(page.getByRole("checkbox", { name: t.virtualize })).toBeChecked();
  const table = grid(page);
  const scroll = table.locator("xpath=..");
  // Header row, filter row and every data row, though only a window of them is rendered.
  await expect(table).toHaveAttribute("aria-rowcount", String(ROW_COUNT + 2));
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
