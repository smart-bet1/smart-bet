import { expect, type Locator, type Page, test } from "@playwright/test";
import { apiQueryOf, bazaSearchFrom } from "../src/features/baza/view.ts";
import { bazaSeed, E2E_API_PORT } from "./baza-data.ts";
import { ru } from "./support.ts";

// База against the real API and the seeded test database (playwright.config.ts): filters typed
// into the grid show exactly the rows the API returns for the same query, and live in the URL.

const { championship, teams, user } = bazaSeed;
const API_URL = `http://127.0.0.1:${E2E_API_PORT}`;
// Every seeded match of the championship; one kicks off at 22:30 UTC on 10 March 2025.
const MATCH_COUNT = 9;
const kickoffHeader = (timeZone: string) => ru.Baza.columns.kickoff.replace("{timeZone}", timeZone);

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
async function apiRows(page: Page, timeZone: string): Promise<string[]> {
  const asOf = await page.locator("time[datetime]").first().getAttribute("datetime");
  // The page's URL read as the page reads it, e.g. its last kickoff day sent as the next day.
  const search = bazaSearchFrom(Object.fromEntries(new URL(page.url()).searchParams));
  const query = new URLSearchParams({ ...apiQueryOf(search, timeZone), asOf: asOf ?? "" });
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

// The browser's zone: the page learns it from the browser and shows kickoffs, and reads the date
// filter's days, in it.
const ZONE = "Europe/Moscow";
test.use({ timezoneId: ZONE });

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await page.goto(`/baza?championshipId=${championship.id}`);
  // The first render is in UTC; the page then refreshes itself in the zone its cookie names.
  await expect(grid(page).getByRole("columnheader", { name: kickoffHeader(ZONE) })).toBeVisible();
  await waitForGrid(page);
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(MATCH_COUNT);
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
  expect(await apiRows(page, ZONE)).toEqual(expected);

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
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(MATCH_COUNT);
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
});

test("kickoffs and the date filter are in the browser's zone", async ({ page }) => {
  // 22:30 UTC on 10 March is 01:30 on 11 March in Moscow.
  const late = grid(page).locator("tbody tr[data-row]", { hasText: "11.03.2025, 01:30" });
  await expect(late).toHaveCount(1);
  await expect(late).toContainText("Gamma FC");
  await expect(late).toContainText("Delta FC");

  const header = kickoffHeader(ZONE);
  const from = grid(page).getByLabel(`${header}: ${ru.DataGrid.dateFrom}`, { exact: true });
  const to = grid(page).getByLabel(`${header}: ${ru.DataGrid.dateTo}`, { exact: true });
  await typeUntil(from, "2025-03-11", () =>
    expect(page).toHaveURL(/[?&]from=2025-03-11(?:&|$)/, { timeout: 3_000 }),
  );
  await typeUntil(to, "2025-03-11", () =>
    expect(page).toHaveURL(/[?&]to=2025-03-11(?:&|$)/, { timeout: 3_000 }),
  );
  const expected = ["Gamma FC – Delta FC 1:0"];
  await expect.poll(() => shownRows(page)).toEqual(expected);
  expect(await apiRows(page, ZONE)).toEqual(expected);
});

test("without a known zone the page shows UTC and says so", async ({ page }) => {
  // As on a first visit, or without JS: no cookie names the browser's zone.
  await page.context().clearCookies({ name: "tz" });
  const res = await page.request.get(`/baza?championshipId=${championship.id}`);
  expect(res.status()).toBe(200);
  const html = await res.text();
  expect(html).toContain(kickoffHeader("UTC"));
  expect(html).toContain("10.03.2025, 22:30");
});
