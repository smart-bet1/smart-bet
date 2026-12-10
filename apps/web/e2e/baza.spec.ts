import { expect, type Locator, type Page, test } from "@playwright/test";
import { displayProfit } from "@smart-bet/analytics";
import { type MatchSummary, matchGridColumns } from "@smart-bet/contracts";
import { apiQueryOf, bazaSearchFrom, summaryQueryOf } from "../src/features/baza/view.ts";
import { bazaSeed, E2E_API_PORT } from "./baza-data.ts";
import { ru } from "./support.ts";

// База against the real API and the seeded test database (playwright.config.ts): filters typed
// into the grid show exactly the rows the API returns for the same query, and live in the URL; the
// summary above the grid is the API's summary for the same filters.

const { championship, teams, user } = bazaSeed;
const API_URL = `http://127.0.0.1:${E2E_API_PORT}`;

async function signIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel(ru.Access.fields.email).fill(user.email);
  await page.getByLabel(ru.Access.fields.password).fill(user.password);
  await page.getByRole("button", { name: ru.Access.signIn.submit }).click();
  await expect(page).toHaveURL(/\/account$/);
}

const grid = (page: Page) => page.getByRole("table", { name: ru.Baza.gridLabel });

/**
 * Waits until React has hydrated the grid: typing into a server-rendered field before then is
 * lost. React marks each element it owns with a `__reactFiber` key.
 */
async function waitForGrid(page: Page) {
  await expect(grid(page).locator("tbody tr[data-row]")).not.toHaveCount(0);
  await grid(page)
    .locator("input")
    .first()
    .evaluate(
      (input) =>
        new Promise<void>((resolve) => {
          const check = () =>
            Object.keys(input).some((key) => key.startsWith("__reactFiber"))
              ? resolve()
              : setTimeout(check, 50);
          check();
        }),
    );
}

/**
 * Types a value and waits for its effect, typing again if it never came: a `__reactFiber` key can
 * appear before React commits the hydration, and text typed in between is lost (seen in WebKit).
 */
async function typeUntil(field: Locator, value: string, effect: () => Promise<void>) {
  await expect(async () => {
    await field.fill("");
    await field.fill(value);
    await effect();
  }).toPass({ intervals: [1_000, 2_000], timeout: 20_000 });
}

/** Each shown row as "home – away score", in order. */
async function shownRows(page: Page): Promise<string[]> {
  return grid(page)
    .locator("tbody tr[data-row]")
    .evaluateAll((rows) =>
      rows.map((row) => {
        const cells = Array.from(row.querySelectorAll("td"), (cell) => cell.textContent ?? "");
        return `${cells[2]} – ${cells[3]} ${cells[4]}`;
      }),
    );
}

/** The API's rows for the page's query, read as of the moment the page shows. */
async function apiRows(page: Page): Promise<string[]> {
  const asOf = await page.locator("time[datetime]").first().getAttribute("datetime");
  // The page's URL read as the page reads it, e.g. its last kickoff day sent as the next day.
  const search = bazaSearchFrom(Object.fromEntries(new URL(page.url()).searchParams));
  const query = new URLSearchParams({ ...apiQueryOf(search), asOf: asOf ?? "" });
  const res = await page.request.get(`${API_URL}/api/matches?${query}`);
  expect(res.status()).toBe(200);
  const body = (await res.json()) as {
    rows: {
      home: { name: string };
      away: { name: string };
      result: { homeGoals: number; awayGoals: number };
    }[];
  };
  return body.rows.map(
    (row) => `${row.home.name} – ${row.away.name} ${row.result.homeGoals}:${row.result.awayGoals}`,
  );
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await page.goto(`/baza?championshipId=${championship.id}`);
  await waitForGrid(page);
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(8);
});

test("odds and team filters show the API's rows and survive a reload", async ({ page }) => {
  const [alpha] = teams;
  const home = grid(page).getByRole("textbox", { name: ru.Baza.columns.home, exact: true });
  await typeUntil(home, "2,1", () =>
    expect(page).toHaveURL(/[?&]home=2%2C1(?:&|$)/, { timeout: 3_000 }),
  );
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(5);

  await grid(page).getByRole("button", { name: alpha.name, exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`[?&]teamId=${alpha.id}(?:&|$)`));
  await expect(page.getByText(ru.Baza.filters.team.replace("{name}", alpha.name))).toBeVisible();

  const expected = ["Alpha FC – Beta FC 2:1", "Gamma FC – Alpha FC 0:0", "Beta FC – Alpha FC 0:2"];
  await expect.poll(() => shownRows(page)).toEqual(expected);
  expect(await apiRows(page)).toEqual(expected);

  await page.reload();
  await waitForGrid(page);
  await expect(
    grid(page).getByRole("textbox", { name: ru.Baza.columns.home, exact: true }),
  ).toHaveValue("2,1");
  await expect(page.getByText(ru.Baza.filters.team.replace("{name}", alpha.name))).toBeVisible();
  expect(await shownRows(page)).toEqual(expected);
});

test("an odds value the API refuses is shown under its column", async ({ page }) => {
  const field = grid(page).getByRole("textbox", { name: ru.Baza.columns.draw, exact: true });
  await typeUntil(field, "1", () =>
    expect(field).toHaveAttribute("aria-invalid", "true", { timeout: 3_000 }),
  );
  await expect(grid(page).getByText(ru.Baza.errors.odds)).toBeVisible();
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(0);

  await field.fill("");
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(8);
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
});

const summaryCards = (page: Page) =>
  page.getByRole("region", { name: ru.CorridorSummary.label }).locator('[data-slot="rate-card"]');

/** Each summary card as "title|value|sample count|small", the matches card first. */
async function shownSummary(page: Page): Promise<string[]> {
  return summaryCards(page).evaluateAll((cards) =>
    cards.map((card) => {
      const text = (slot: string) =>
        card.querySelector(`[data-slot="${slot}"]`)?.textContent?.replace(/\s+/g, " ").trim();
      const rate = card.querySelector('[data-slot="rate"]');
      const sample = text("rate-sample") ?? text("rate-value") ?? "";
      const value = text("rate-sample") === undefined ? "" : (text("rate-value") ?? "");
      const small = rate?.getAttribute("data-small-sample") === "true";
      return `${card.querySelector("p")?.textContent}|${value}|${sample.replace(/\D/g, "")}|${small}`;
    }),
  );
}

/** The API's summary for the page's query, read as of the moment the grid shows, as cards. */
async function apiSummary(page: Page): Promise<string[]> {
  const asOf = await page.locator("time[datetime]").first().getAttribute("datetime");
  const search = bazaSearchFrom(Object.fromEntries(new URL(page.url()).searchParams));
  const query = new URLSearchParams({ ...summaryQueryOf(search), asOf: asOf ?? "" });
  const res = await page.request.get(`${API_URL}/api/matches/summary?${query}`);
  expect(res.status()).toBe(200);
  const body = (await res.json()) as MatchSummary;
  const matches = `${ru.CorridorSummary.matches}||${body.matchCount}|${body.matchCount < body.smallSampleThreshold}`;
  return [
    matches,
    ...matchGridColumns.map((column) => {
      const { bets, profit, smallSample } = body.outcomes[column];
      const value = bets === 0 ? ru.Rate.noValue : `${displayProfit(profit)}${ru.Rate.unit.units}`;
      return `${ru.Baza.columns[column]}|${value}|${bets}|${smallSample}`;
    }),
  ];
}

const chartSelect = (page: Page) => page.getByLabel(ru.Baza.summary.chartOutcome);
const chartTitle = (column: (typeof matchGridColumns)[number]) =>
  ru.Baza.summary.chartTitle.replace("{outcome}", ru.Baza.columns[column]);

test("the summary is the API's for the grid's filters, flags a small sample and survives a reload", async ({
  page,
}) => {
  await expect.poll(() => shownSummary(page)).toEqual(await apiSummary(page));
  await expect(page.getByRole("heading", { name: chartTitle("home") })).toBeVisible();
  await expect(page.locator(".recharts-line-curve")).toHaveCount(1);
  await expect(page.getByText(ru.HistoryNote.label)).toBeVisible();

  const home = grid(page).getByRole("textbox", { name: ru.Baza.columns.home, exact: true });
  await typeUntil(home, "2,1", () =>
    expect(page).toHaveURL(/[?&]home=2%2C1(?:&|$)/, { timeout: 3_000 }),
  );
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(5);
  // Five matches at a threshold of five: no card is flagged.
  await expect.poll(() => shownSummary(page)).toEqual(await apiSummary(page));
  await expect(summaryCards(page).locator('[data-small-sample="true"]')).toHaveCount(0);

  await expect(async () => {
    await chartSelect(page).selectOption("home");
    await chartSelect(page).selectOption("draw");
    await expect(page).toHaveURL(/[?&]chart=draw(?:&|$)/, { timeout: 3_000 });
  }).toPass({ intervals: [1_000, 2_000], timeout: 20_000 });
  await expect(page.getByRole("heading", { name: chartTitle("draw") })).toBeVisible();

  const [alpha] = teams;
  await grid(page).getByRole("button", { name: alpha.name, exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`[?&]teamId=${alpha.id}(?:&|$)`));
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(3);
  // Three matches: every card is a small sample, and so is the chart's outcome.
  const small = await apiSummary(page);
  await expect.poll(() => shownSummary(page)).toEqual(small);
  expect(small.every((card) => card.endsWith("|true"))).toBe(true);
  const curve = page.getByTestId("equity-curve");
  await expect(curve.getByRole("button", { name: ru.Rate.smallSample })).toBeVisible();
  await expect(page).toHaveURL(/[?&]chart=draw(?:&|$)/);

  await page.reload();
  await waitForGrid(page);
  await expect(chartSelect(page)).toHaveValue("draw");
  await expect(page.getByRole("heading", { name: chartTitle("draw") })).toBeVisible();
  await expect(page.locator(".recharts-line-curve")).toHaveCount(1);
  expect(await shownSummary(page)).toEqual(small);
});
