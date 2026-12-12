import { expect, type Locator, type Page, type Request, test } from "@playwright/test";
import { displayProfit } from "@smart-bet/analytics";
import {
  type MatchSummary,
  matchGridColumns,
  matchGridCursor,
  type SavedFilterPage,
} from "@smart-bet/contracts";
import {
  apiQueryOf,
  type BazaSearch,
  bazaSearchFrom,
  summaryQueryOf,
} from "../src/features/baza/view.ts";
import { formatDateTime } from "../src/i18n/format.ts";
import { bazaSeed, E2E_API_PORT } from "./baza-data.ts";
import { datesButtonShowing, openDates, pickerDay, ru, tabTo } from "./support.ts";

const range = (from: string, to: string) =>
  ru.Baza.dates.range.replace("{from}", from).replace("{to}", to);
const fromOnly = (from: string) => ru.Baza.dates.fromOnly.replace("{from}", from);

// База against the real API and the seeded test database (playwright.config.ts): filters typed
// into the grid show exactly the rows the API returns for the same query, and live in the URL; the
// summary above the grid is the API's summary for the same filters.

const { championship, teams, user } = bazaSeed;
const API_URL = `http://127.0.0.1:${E2E_API_PORT}`;
// Every seeded match of the championship; one kicks off at 22:30 UTC on 10 March 2025.
const MATCH_COUNT = 9;

/**
 * Signs in and waits for the API's answer, however long a cold `next dev` takes to compile the
 * auth route. A click before hydration submits the form natively (a page reload) instead of
 * sending the API request, so the form is filled and submitted again until the request goes out.
 * It returns once the account page and its refresh have settled.
 */
async function signIn(page: Page) {
  // The form then runs router.replace("/account") and router.refresh(), one RSC fetch each. In
  // WebKit a later goto cancels the refresh's fetch and Next falls back to a full load of
  // /account, so signIn returns only once both fetches have started and none is in flight.
  let rscInFlight = 0;
  let accountFetches = 0;
  const isRsc = (request: Request) => request.headers().rsc === "1";
  const start = (request: Request) => {
    if (!isRsc(request)) return;
    rscInFlight += 1;
    if (new URL(request.url()).pathname === "/account") accountFetches += 1;
  };
  page.on("request", start);
  const settle = (request: Request) => {
    if (isRsc(request)) rscInFlight -= 1;
  };
  page.on("requestfinished", settle);
  page.on("requestfailed", settle);
  await page.goto("/sign-in");
  let sent: Request | undefined;
  const captureSignIn = (request: Request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/auth/sign-in/email"
    )
      sent ??= request;
  };
  // WebKit can dispatch a click after the short request wait expires. Keep observing across
  // retries and finish each click before deciding whether to submit again.
  page.on("request", captureSignIn);
  try {
    await expect(async () => {
      if (sent) return;
      await page.getByLabel(ru.Access.fields.email).fill(user.email, { timeout: 3_000 });
      await page.getByLabel(ru.Access.fields.password).fill(user.password, { timeout: 3_000 });
      if (!sent)
        await page.getByRole("button", { name: ru.Access.signIn.submit }).click({ timeout: 8_000 });
      await expect.poll(() => sent, { timeout: 2_000 }).toBeDefined();
    }).toPass({ intervals: [1_000, 2_000], timeout: 20_000 });
  } finally {
    page.off("request", captureSignIn);
  }
  expect((await sent?.response())?.status()).toBe(200);
  await expect(page).toHaveURL(/\/account$/);
  await expect(
    page.getByRole("heading", { name: ru.Access.account.title, exact: true }),
  ).toBeVisible();
  await expect.poll(() => accountFetches >= 2 && rscInFlight === 0).toBe(true);
  page.off("request", start);
  page.off("requestfinished", settle);
  page.off("requestfailed", settle);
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
        return `${cells[2]} ${cells[3]}`;
      }),
    );
}

/**
 * The API's rows for the page's query, or the search given, read as of the moment the page shows.
 */
async function apiRows(page: Page, timeZone: string, given?: BazaSearch): Promise<string[]> {
  const asOf = await page.locator("time[datetime]").first().getAttribute("datetime");
  // The page's URL read as the page reads it, e.g. its last kickoff day sent as the next day.
  const search = given ?? bazaSearchFrom(Object.fromEntries(new URL(page.url()).searchParams));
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
const LATE_IN_ZONE = "11.03.2025, 01:30";
test.use({ timezoneId: ZONE });

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await page.goto(`/baza?championshipId=${championship.id}`);
  // The first render is in UTC; the page then refreshes itself in the zone its cookie names:
  // 22:30 UTC on 10 March is 01:30 on 11 March in Moscow.
  await expect(grid(page).locator("tbody tr[data-row]", { hasText: LATE_IN_ZONE })).toHaveCount(1);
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

  // 2,1 covers 2.1 up to 2.2: Delta FC's 2.1020 is in, Beta FC's 2.0990 is not.
  const expected = ["Alpha FC – Beta FC 2:1", "Gamma FC – Alpha FC 0:0", "Delta FC – Alpha FC 3:1"];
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

test("the match column shows both teams, each its own team filter", async ({ page }) => {
  const [alpha, , gamma] = teams;
  const header = grid(page).getByRole("columnheader", { name: ru.Baza.columns.match, exact: true });
  const column = await header.evaluate((th) => (th as HTMLTableCellElement).cellIndex);
  const cell = grid(page)
    .locator("tbody tr[data-row]")
    .locator(`td:nth-child(${column + 1})`, { hasText: `${gamma.name} – ${alpha.name}` });
  await expect(cell).toHaveCount(1);
  const away = cell.getByRole("button", { name: alpha.name, exact: true });
  await expect(away).toHaveAttribute("title", ru.Baza.filterByTeam.replace("{name}", alpha.name));

  // The away team is a filter by that team alone, as its own column's cell was.
  await away.click();
  await expect(page).toHaveURL(new RegExp(`[?&]teamId=${alpha.id}(?:&|$)`));
  await expect(page.getByText(ru.Baza.filters.team.replace("{name}", alpha.name))).toBeVisible();

  await cell.getByRole("button", { name: gamma.name, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`[?&]teamId=${gamma.id}(?:&|$)`));
});

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A cell's accessible name: what a click on it does, with the price as shown. */
const oddsName = (
  action: "filterByOdds" | "unfilterByOdds",
  column: (typeof matchGridColumns)[number],
  odds: string,
) => ru.Baza[action].replace("{column}", ru.Baza.columns[column]).replace("{odds}", odds);

/** The odds button of a row's column, whatever its price, and the price the API gave. */
function oddsCell(row: Locator, column: (typeof matchGridColumns)[number]) {
  const prefixes = (["filterByOdds", "unfilterByOdds"] as const).map((action) =>
    escapeRegExp(oddsName(action, column, "")),
  );
  const button = row.getByRole("button", { name: new RegExp(`^(?:${prefixes.join("|")})`) });
  // The cell's title is the price as the API gave it.
  const price = async () => (await button.locator("xpath=..").getAttribute("title")) ?? "";
  return { button, price };
}

const oddsInUrl = (column: string, price: string) =>
  new RegExp(`[?&]${column}=${escapeRegExp(price)}(?:&|$)`);

test("a click on odds adds them to the filters, replaces its column's value or removes it", async ({
  page,
}) => {
  const rows = grid(page).locator("tbody tr[data-row]");
  const field = (column: (typeof matchGridColumns)[number]) =>
    grid(page).getByRole("textbox", { name: ru.Baza.columns[column], exact: true });
  const showsApiRows = async () => {
    await expect.poll(() => shownRows(page)).toEqual(await apiRows(page, ZONE));
  };

  // Alpha FC – Beta FC, whose home price is 2.1000.
  const home = oddsCell(rows.filter({ hasText: "Alpha FC" }).filter({ hasText: "2:1" }), "home");
  await expect(home.button).toHaveAccessibleName(oddsName("filterByOdds", "home", "2.10"));
  expect(await home.price()).toBe("2.1000");
  // A click before hydration does nothing; it is repeated until the URL follows.
  await expect(async () => {
    await home.button.click();
    await expect(page).toHaveURL(oddsInUrl("home", "2.10"), { timeout: 3_000 });
  }).toPass({ intervals: [1_000, 2_000], timeout: 20_000 });
  await expect(page).toHaveURL(new RegExp(`[?&]championshipId=${championship.id}(?:&|$)`));
  // The field holds the price as the cell shows it.
  await expect(home.button).toHaveText("2.10");
  await expect(field("home")).toHaveValue("2.10");
  await expect(home.button).toHaveAccessibleName(oddsName("unfilterByOdds", "home", "2.10"));
  await expect(rows).toHaveCount(5);
  await showsApiRows();
  // The summary above the grid follows the same filters.
  await expect.poll(() => shownSummary(page)).toEqual(await apiSummary(page));

  // Gamma FC – Alpha FC, 0:0, whose home price 2.1005 is in the 2.10 filter but is not 2.1.
  const other = rows.filter({ hasText: "Gamma FC" }).filter({ hasText: "0:0" });
  const otherHome = oddsCell(other, "home");
  expect(await otherHome.price()).toBe("2.1005");
  await expect(otherHome.button).toHaveAccessibleName(
    new RegExp(`^${escapeRegExp(oddsName("filterByOdds", "home", ""))}`),
  );

  // A click in another column adds its price; the home filter stays.
  const draw = oddsCell(other, "draw");
  // The price as the cell shows it: at least two decimals.
  const drawPrice = (await draw.button.textContent()) ?? "";
  expect(drawPrice).toMatch(/^\d+\.\d{2,4}$/);
  await draw.button.click();
  await expect(page).toHaveURL(oddsInUrl("draw", drawPrice));
  await expect(page).toHaveURL(oddsInUrl("home", "2.10"));
  await expect(field("home")).toHaveValue("2.10");
  await expect(field("draw")).toHaveValue(drawPrice);
  await showsApiRows();

  // Another price in a filtered column replaces its value, from the keyboard too; Shift is not
  // special.
  await otherHome.button.focus();
  await page.keyboard.press("Shift+Enter");
  await expect(page).toHaveURL(oddsInUrl("home", "2.1005"));
  await expect(page).toHaveURL(oddsInUrl("draw", drawPrice));
  await expect(field("home")).toHaveValue("2.1005");
  await showsApiRows();

  // A click on the price already in its column's filter removes that filter alone, with Shift too.
  await expect(draw.button).toHaveAccessibleName(
    new RegExp(`^${escapeRegExp(oddsName("unfilterByOdds", "draw", ""))}`),
  );
  await draw.button.click({ modifiers: ["Shift"] });
  await expect(page).not.toHaveURL(/[?&]draw=/);
  await expect(page).toHaveURL(oddsInUrl("home", "2.1005"));
  await expect(field("draw")).toHaveValue("");
  await showsApiRows();

  await otherHome.button.click();
  await expect(page).toHaveURL(new RegExp(`/baza\\?championshipId=${championship.id}$`));
  await expect(field("home")).toHaveValue("");
  await showsApiRows();
});

test("a cell without a price is not a button", async ({ page }) => {
  await page.goto(`/baza?championshipId=${bazaSeed.pagingChampionship.id}`);
  await waitForGrid(page);
  const prefix = ru.Baza.filterByOdds.split("{column}")[0] ?? "";
  await expect(grid(page).locator("tbody tr[data-row]").first()).toContainText(ru.Baza.noPrice);
  await expect(
    grid(page).getByRole("button", { name: new RegExp(`^${escapeRegExp(prefix)}`) }),
  ).toHaveCount(0);
});

test("an odds value the API would refuse is not sent: the last search stays on the page", async ({
  page,
}) => {
  const url = page.url();
  const championshipLabel = page.getByText(
    ru.Baza.filters.championship.replace("{name}", championship.name),
  );
  await expect(championshipLabel).toBeVisible();
  await expect(summaryCards(page)).toHaveCount(1 + matchGridColumns.length);
  const field = grid(page).getByRole("textbox", { name: ru.Baza.columns.draw, exact: true });
  await typeUntil(field, "abc", () =>
    expect(field).toHaveAttribute("aria-invalid", "true", { timeout: 3_000 }),
  );
  const hint = grid(page).getByText(ru.Baza.errors.odds);
  await expect(hint).toBeVisible();
  // Readable: one or two lines, not a column of words as narrow as the field.
  const lineHeight = await hint.evaluate((el) =>
    Number.parseFloat(getComputedStyle(el).lineHeight),
  );
  expect((await hint.boundingBox())?.height).toBeLessThanOrEqual(2 * lineHeight + 1);

  expect(page.url()).toBe(url);
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(MATCH_COUNT);
  await expect(championshipLabel).toBeVisible();
  await expect(summaryCards(page)).toHaveCount(1 + matchGridColumns.length);
  await expect(page.locator(".recharts-line-curve")).toHaveCount(1);

  // A neighbour refused for the same reason: it is shown once, not one hint over the other.
  const home = grid(page).getByRole("textbox", { name: ru.Baza.columns.home, exact: true });
  await typeUntil(home, "abc", () =>
    expect(home).toHaveAttribute("aria-invalid", "true", { timeout: 3_000 }),
  );
  await expect(grid(page).locator('[data-slot="data-grid-filter-error"]')).toHaveCount(1);

  // Another field's odds are sent; the unsent ones stay typed, with their reason.
  await typeUntil(home, "3,4", () =>
    expect(page).toHaveURL(/[?&]home=3%2C4(?:&|$)/, { timeout: 3_000 }),
  );
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await expect(field).toHaveValue("abc");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(home).not.toHaveAttribute("aria-invalid", "true");

  await field.fill("");
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await expect(hint).toHaveCount(0);
});

test("a search with no rows still names its championship", async ({ page }) => {
  const field = grid(page).getByRole("textbox", { name: ru.Baza.columns.draw, exact: true });
  await typeUntil(field, "999", () =>
    expect(page).toHaveURL(/[?&]draw=999(?:&|$)/, { timeout: 3_000 }),
  );
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(0);
  await expect(
    page.getByText(ru.Baza.filters.championship.replace("{name}", championship.name)),
  ).toBeVisible();
});

test("an odds value in a link that the API refuses is shown under its column", async ({ page }) => {
  await page.goto(`/baza?championshipId=${championship.id}&draw=1`);
  const field = grid(page).getByRole("textbox", { name: ru.Baza.columns.draw, exact: true });
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(grid(page).getByText(ru.Baza.errors.odds)).toBeVisible();
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(0);

  await typeUntil(field, "", () =>
    expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(MATCH_COUNT, { timeout: 3_000 }),
  );
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
});

/** The grid's scroll area: the table's parent. */
const scrollArea = (page: Page) => grid(page).locator("xpath=..");
const scrollLeft = (page: Page) => scrollArea(page).evaluate((area) => area.scrollLeft);

test("the header row stays in sight, over its columns, while the rows scroll", async ({ page }) => {
  // Shorter than the grid, so its rows cannot all be in sight at once.
  await page.setViewportSize({ width: 900, height: 220 });
  const header = (name: string) => grid(page).getByRole("columnheader", { name, exact: true });
  const last = grid(page).locator("tbody tr[data-row]").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await expect(header(ru.Baza.columns.championship)).toBeInViewport();

  await scrollArea(page).evaluate((area) => {
    area.scrollLeft = 300;
  });
  const away = header(ru.Baza.columns.away);
  await expect(away).toBeInViewport();
  const index = await away.evaluate((th) => (th as HTMLTableCellElement).cellIndex);
  const cell = last.locator("td").nth(index);
  const [headerBox, cellBox] = [await away.boundingBox(), await cell.boundingBox()];
  expect(headerBox?.x).toBe(cellBox?.x);
  expect(headerBox?.width).toBe(cellBox?.width);
});

test("an odds filter field shows 3.333 in full, in either density", async ({ page }) => {
  for (const column of matchGridColumns) {
    const field = grid(page).getByRole("textbox", { name: ru.Baza.columns[column], exact: true });
    // Set without an input event: the width is what is checked, not the search.
    await field.evaluate((input: HTMLInputElement) => {
      input.value = "3.333";
    });
  }
  for (const density of ["compact", "comfortable"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.gridDensity = value;
    }, density);
    const { holding, clipped } = await grid(page)
      .locator("input[data-grid-filter]")
      .evaluateAll((inputs) => {
        const odds = (inputs as HTMLInputElement[]).filter((input) => input.value === "3.333");
        return {
          holding: odds.length,
          clipped: odds
            .filter((input) => input.scrollWidth > input.clientWidth)
            .map((input) => input.getAttribute("aria-label")),
        };
      });
    // Every odds field still holds the value, so an empty list means none is clipped.
    expect(holding, density).toBe(matchGridColumns.length);
    expect(clipped, density).toEqual([]);
  }
});

test("another view opens scrolled to the grid's start; typing a filter keeps the scroll", async ({
  page,
}) => {
  const lastColumn = matchGridColumns[matchGridColumns.length - 1] ?? "home";
  const field = grid(page).getByRole("textbox", { name: ru.Baza.columns[lastColumn], exact: true });
  await typeUntil(field, "1,2", () =>
    expect(page).toHaveURL(new RegExp(`[?&]${lastColumn}=1%2C2(?:&|$)`), { timeout: 3_000 }),
  );
  // The new rows are in: typing has not scrolled the grid back.
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await expect.poll(() => scrollLeft(page)).toBeGreaterThan(0);

  await page.getByRole("button", { name: ru.Baza.filters.clearChampionship }).click();
  await expect(page).not.toHaveURL(/[?&]championshipId=/);
  await expect.poll(() => scrollLeft(page)).toBe(0);
});

const summaryCards = (page: Page) =>
  page
    .getByRole("region", { name: ru.CorridorSummary.label, exact: true })
    .locator('[data-slot="rate-card"]');

/** Each summary card as "title|value|sample count", the matches card first. */
async function shownSummary(page: Page): Promise<string[]> {
  return summaryCards(page).evaluateAll((cards) =>
    cards.map((card) => {
      const text = (slot: string) =>
        card.querySelector(`[data-slot="${slot}"]`)?.textContent?.replace(/\s+/g, " ").trim();
      const sample = text("rate-sample") ?? text("rate-value") ?? "";
      const value = text("rate-sample") === undefined ? "" : (text("rate-value") ?? "");
      return `${card.querySelector("p")?.textContent}|${value}|${sample.replace(/\D/g, "")}`;
    }),
  );
}

/** The API's summary for the page's query, read as of the moment the grid shows, as cards. */
async function apiSummary(page: Page): Promise<string[]> {
  const asOf = await page.locator("time[datetime]").first().getAttribute("datetime");
  const search = bazaSearchFrom(Object.fromEntries(new URL(page.url()).searchParams));
  const query = new URLSearchParams({ ...summaryQueryOf(search, ZONE), asOf: asOf ?? "" });
  const res = await page.request.get(`${API_URL}/api/matches/summary?${query}`);
  expect(res.status()).toBe(200);
  const body = (await res.json()) as MatchSummary;
  const matches = `${ru.CorridorSummary.matches}||${body.matchCount}`;
  return [
    matches,
    ...matchGridColumns.map((column) => {
      const { bets, profit } = body.outcomes[column];
      const value = bets === 0 ? ru.Rate.noValue : `${displayProfit(profit)}${ru.Rate.unit.units}`;
      return `${ru.Baza.columns[column]}|${value}|${bets}`;
    }),
  ];
}

const chartSelect = (page: Page) => page.getByLabel(ru.Baza.summary.chartOutcome);
// The select names the outcome; the chart says it in its accessible name, not a visible title.
const chart = (page: Page, column: (typeof matchGridColumns)[number]) =>
  page.getByRole("figure", {
    name: ru.Baza.summary.chartLabel.replace("{outcome}", ru.Baza.columns[column]),
  });

test("only a new effective filter sends an application, without waiting to show zero rows", async ({
  page,
}) => {
  let allowFailure: () => void = () => {};
  const stalled = new Promise<void>((resolve) => {
    allowFailure = resolve;
  });
  const posts: Request[] = [];
  await page.route("**/baza?*", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    posts.push(request);
    if (!request.postData()?.includes("99998")) return route.continue();
    await stalled;
    await route.fulfill({ status: 503 });
  });

  const rows = grid(page).locator("tbody tr[data-row]");
  try {
    const pageAsOf = "2025-04-01T00:00:00.000Z";
    const cursor = matchGridCursor(pageAsOf, {
      id: championship.id,
      kickoffAt: "2025-03-08T00:00:00.000Z",
    });
    await page.goto(`/baza?championshipId=${championship.id}&cursor=${cursor}`);
    await waitForGrid(page);
    await page.getByRole("link", { name: ru.Baza.pages.first }).click();
    await expect(page).toHaveURL(
      (url) =>
        url.searchParams.get("championshipId") === championship.id &&
        url.searchParams.get("asOf") === pageAsOf &&
        !url.searchParams.has("cursor"),
    );
    await page.goto(`/baza?championshipId=${championship.id}&home=2.1`);
    await waitForGrid(page);
    await page.reload();
    await waitForGrid(page);
    await expect(async () => {
      await chartSelect(page).selectOption("home");
      await chartSelect(page).selectOption("draw");
      await expect(page).toHaveURL(/[?&]chart=draw(?:&|$)/, { timeout: 3_000 });
    }).toPass({ intervals: [1_000, 2_000], timeout: 20_000 });
    const home = grid(page).getByRole("textbox", { name: ru.Baza.columns.home, exact: true });
    await typeUntil(home, "02,1000", () =>
      expect(page).toHaveURL(/[?&]home=02%2C1000(?:&|$)/, { timeout: 3_000 }),
    );
    await expect(rows).toHaveCount(5);
    expect(posts).toHaveLength(0);

    await typeUntil(home, "99999", () =>
      expect(page).toHaveURL(/[?&]home=99999(?:&|$)/, { timeout: 3_000 }),
    );
    await expect(rows).toHaveCount(0);
    await expect.poll(() => posts.length).toBe(1);
    const [accepted] = posts;
    expect((await accepted?.response())?.status()).toBe(200);
    expect(accepted?.postData()).toContain("99999");
    const asOf = await page.locator("time[datetime]").getAttribute("datetime");
    expect(asOf).not.toBeNull();
    expect(accepted?.postData()).toContain(`"asOf":"${asOf}"`);
    expect(accepted?.postData()).not.toContain('"chart"');

    await typeUntil(home, "99998", () =>
      expect(page).toHaveURL(/[?&]home=99998(?:&|$)/, { timeout: 3_000 }),
    );
    await expect(rows).toHaveCount(0);
    await expect.poll(() => posts.length).toBe(2);
  } finally {
    allowFailure();
    await page.unrouteAll({ behavior: "wait" });
  }
  await expect(rows).toHaveCount(0);
});

test("a valid filter edit does not send an application when the displayed read fails", async ({
  page,
}) => {
  const posts: Request[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/baza")
      posts.push(request);
  });
  await page.goto(`/baza?championshipId=${championship.id}&asOf=2090-01-01T00%3A00%3A00Z`);
  await expect(page.getByText(ru.Baza.errors.link)).toBeVisible();
  const home = grid(page).getByRole("textbox", { name: ru.Baza.columns.home, exact: true });
  await typeUntil(home, "2.1", () =>
    expect(page).toHaveURL(/[?&]home=2\.1(?:&|$)/, { timeout: 3_000 }),
  );
  await expect(page.getByText(ru.Baza.errors.link)).toBeVisible();
  await expect(page.locator('[aria-busy="true"]').filter({ has: grid(page) })).toHaveCount(0);
  expect(posts).toHaveLength(0);
});

test("the summary is the API's for the grid's filters, under one data moment, and survives a reload", async ({
  page,
}) => {
  await expect.poll(() => shownSummary(page)).toEqual(await apiSummary(page));
  // The data moment is one "Данные на" line in the browser's zone, without naming it; no card or
  // chart repeats it.
  const moment = page.locator("time[datetime]");
  await expect(moment).toHaveCount(1);
  const asOf = (await moment.getAttribute("datetime")) ?? "";
  const shown = formatDateTime(asOf, { locale: "ru", timeZone: ZONE });
  await expect(moment).toHaveText(ru.Baza.asOf.replace("{dateTime}", shown));
  await expect(page.getByText(ru.Baza.asOf.replace("{dateTime}", ""))).toHaveCount(1);
  await expect(chart(page, "home")).toBeVisible();
  await expect(page.getByRole("heading", { name: ru.Baza.columns.home })).toHaveCount(0);
  await expect(page.locator(".recharts-line-curve")).toHaveCount(1);
  await expect(page.getByText(ru.HistoryNote.label)).toBeVisible();

  const home = grid(page).getByRole("textbox", { name: ru.Baza.columns.home, exact: true });
  await typeUntil(home, "2,1", () =>
    expect(page).toHaveURL(/[?&]home=2%2C1(?:&|$)/, { timeout: 3_000 }),
  );
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(5);
  await expect.poll(() => shownSummary(page)).toEqual(await apiSummary(page));

  await expect(async () => {
    await chartSelect(page).selectOption("home");
    await chartSelect(page).selectOption("draw");
    await expect(page).toHaveURL(/[?&]chart=draw(?:&|$)/, { timeout: 3_000 });
  }).toPass({ intervals: [1_000, 2_000], timeout: 20_000 });
  await expect(chart(page, "draw")).toBeVisible();

  const [alpha] = teams;
  await grid(page).getByRole("button", { name: alpha.name, exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`[?&]teamId=${alpha.id}(?:&|$)`));
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(3);
  // Three matches: every card still shows its value with its sample.
  const small = await apiSummary(page);
  await expect.poll(() => shownSummary(page)).toEqual(small);
  await expect(page).toHaveURL(/[?&]chart=draw(?:&|$)/);

  await page.reload();
  await waitForGrid(page);
  await expect(chartSelect(page)).toHaveValue("draw");
  await expect(chart(page, "draw")).toBeVisible();
  await expect(page.locator(".recharts-line-curve")).toHaveCount(1);
  expect(await shownSummary(page)).toEqual(small);
});

test("kickoffs and the date filter are in the browser's zone", async ({ page }) => {
  const late = grid(page).locator("tbody tr[data-row]", { hasText: LATE_IN_ZONE });
  await expect(late).toHaveCount(1);
  await expect(late).toContainText("Gamma FC");
  await expect(late).toContainText("Delta FC");

  // Times are in the browser's zone, which the header does not name.
  const header = ru.Baza.columns.kickoff;
  await expect(grid(page).getByRole("columnheader", { name: header, exact: true })).toBeVisible();
  await page.goto(`/baza?championshipId=${championship.id}&from=2025-03-10`);
  await expect(datesButtonShowing(page, fromOnly("10.03.2025"))).toBeVisible();
  const dialog = await openDates(page);
  // Only the start is chosen, so the next day picked is the end; the start is picked again.
  await dialog.getByRole("button", { name: `${ru.Baza.dates.from}: 10.03.2025` }).click();
  await pickerDay(dialog, "2025-03-11").click();
  await pickerDay(dialog, "2025-03-11").click();
  await dialog.getByRole("button", { name: ru.Baza.dates.apply }).click();
  await expect(page).toHaveURL(/[?&]from=2025-03-11&to=2025-03-11(?:&|$)/);
  await expect(dialog).toBeHidden();
  await expect(datesButtonShowing(page, range("11.03.2025", "11.03.2025"))).toBeFocused();
  const expected = ["Gamma FC – Delta FC 1:0"];
  await expect.poll(() => shownRows(page)).toEqual(expected);
  expect(await apiRows(page, ZONE)).toEqual(expected);
});

test("a period, the × on the button and the picker's reset set and remove the dates", async ({
  page,
}) => {
  await expect(datesButtonShowing(page, ru.Baza.dates.all)).toBeVisible();
  await expect(page.getByRole("button", { name: ru.Baza.dates.clear })).toHaveCount(0);

  let dialog = await openDates(page);
  await dialog.getByRole("button", { name: ru.Baza.dates.presets["30d"] }).click();
  await expect(page).toHaveURL(/[?&]period=30d(?:&|$)/);
  await expect(dialog).toBeHidden();
  await expect(datesButtonShowing(page, ru.Baza.dates.chosen["30d"])).toBeFocused();

  // Removed in one click, without opening the picker; from the keyboard, focus stays on the button.
  const clear = page.getByRole("button", { name: ru.Baza.dates.clear });
  await clear.focus();
  await page.keyboard.press("Enter");
  await expect(page).not.toHaveURL(/[?&](?:period|from|to)=/);
  await expect(datesButtonShowing(page, ru.Baza.dates.all)).toBeFocused();
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(MATCH_COUNT);

  dialog = await openDates(page);
  await dialog.getByRole("button", { name: ru.Baza.dates.presets.ytd }).click();
  await expect(page).toHaveURL(/[?&]period=ytd(?:&|$)/);
  dialog = await openDates(page);
  await expect(
    dialog.getByRole("button", { name: ru.Baza.dates.presets.ytd, pressed: true }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: ru.Baza.dates.reset }).click();
  await expect(page).not.toHaveURL(/[?&](?:period|from|to)=/);
  await expect(datesButtonShowing(page, ru.Baza.dates.all)).toBeFocused();
});

test("an end alone is a date filter, and the API's refusal of the dates shows under the button", async ({
  page,
}) => {
  await page.goto(`/baza?championshipId=${championship.id}&from=2025-03-10`);
  const dialog = await openDates(page);
  await dialog.getByRole("button", { name: `${ru.Baza.dates.from}: 10.03.2025` }).click();
  await dialog.getByRole("button", { name: ru.Baza.dates.clearFrom }).click();
  await dialog
    .getByRole("button", { name: `${ru.Baza.dates.to}: ${ru.Baza.dates.notChosen}` })
    .click();
  await pickerDay(dialog, "2025-03-09").click();
  await dialog.getByRole("button", { name: ru.Baza.dates.apply }).click();
  await expect(page).toHaveURL(/[?&]to=2025-03-09(?:&|$)/);
  expect(new URL(page.url()).searchParams.has("from")).toBe(false);
  const toOnly = ru.Baza.dates.toOnly.replace("{to}", "09.03.2025");
  await expect(datesButtonShowing(page, toOnly)).toBeFocused();

  // A day that does not exist, typed into the link: the API refuses it, the button says why.
  await page.goto(`/baza?championshipId=${championship.id}&from=2025-02-30`);
  const refused = datesButtonShowing(page, fromOnly("2025-02-30"));
  await expect(refused).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText(ru.Baza.errors.kickoff, { exact: true })).toBeVisible();
});

test("the date picker opens, moves, selects and closes from the keyboard", async ({
  page,
  browserName,
}) => {
  const button = datesButtonShowing(page, ru.Baza.dates.all);
  await tabTo(page, browserName, button);
  const dialog = page.getByRole("dialog", { name: ru.Baza.dates.dialog });
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass({ intervals: [1_000, 2_000], timeout: 20_000 });
  // The calendar has the focus, on today; an arrow moves it a day on.
  const focusedDay = () =>
    page.evaluate(() => document.activeElement?.closest("td")?.getAttribute("data-day") ?? null);
  await expect.poll(focusedDay).not.toBeNull();
  const today = await focusedDay();
  await page.keyboard.press("ArrowRight");
  await expect.poll(focusedDay).not.toBe(today);
  const day = (await focusedDay()) ?? "";
  await page.keyboard.press("Enter");
  const [year, month, date] = day.split("-");
  const shown = `${date}.${month}.${year}`;
  await expect(
    dialog.getByRole("button", { name: `${ru.Baza.dates.from}: ${shown}` }),
  ).toBeVisible();

  // Escape closes without applying; focus is back on the button.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
  await expect(page).not.toHaveURL(/[?&](?:period|from|to)=/);

  // Picked again and applied from the keyboard.
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await expect.poll(focusedDay).toBe(today);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await tabTo(page, browserName, dialog.getByRole("button", { name: ru.Baza.dates.apply }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`[?&]from=${day}(?:&|$)`));
  await expect(datesButtonShowing(page, fromOnly(shown))).toBeFocused();
});

test("a rolling period in a link covers the days through the day of its moment", async ({
  page,
}) => {
  const label = ru.Baza.dates.chosen["7d"];
  // The link pins its moment, so it shows the same days on any day it is opened: the 7 days
  // through that moment's day in Moscow, the late match of 10 March (11 March there) included.
  const opened = async (asOf: string, days: { from: string; to: string }, count: number) => {
    await page.goto(`/baza?championshipId=${championship.id}&asOf=${asOf}&period=7d`);
    await expect(datesButtonShowing(page, label)).toBeVisible();
    await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(count);
    const asked = { championshipId: championship.id, ...days };
    expect(await shownRows(page)).toEqual(await apiRows(page, ZONE, asked));
  };
  await opened("2025-03-12T12:00:00.000Z", { from: "2025-03-06", to: "2025-03-12" }, 4);
  // Another moment: the same period, the week that ends on its day.
  await opened("2025-03-09T12:00:00.000Z", { from: "2025-03-03", to: "2025-03-09" }, 6);

  // The picker shows the period's days; a start picked in it replaces the period with a range.
  const dialog = await openDates(page);
  await expect(
    dialog.getByRole("button", { name: `${ru.Baza.dates.to}: 09.03.2025` }),
  ).toBeVisible();
  await pickerDay(dialog, "2025-03-05").click();
  await dialog.getByRole("button", { name: ru.Baza.dates.apply }).click();
  await expect(page).toHaveURL(/[?&]from=2025-03-05&to=2025-03-09(?:&|$)/);
  expect(new URL(page.url()).searchParams.has("period")).toBe(false);
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(4);
});

test("a period's days follow the zone the page learns, and an odds edit keeps the period", async ({
  page,
}) => {
  // As on a first visit: the page renders in UTC, then again in the browser's zone.
  await page.context().clearCookies({ name: "tz" });
  // 22:00 UTC on 12 March is already 13 March in Moscow.
  await page.goto(
    `/baza?championshipId=${championship.id}&asOf=2025-03-12T22:00:00.000Z&period=7d`,
  );
  await waitForGrid(page);
  // The picker shows the period's days in the browser's zone, not in UTC.
  const dialog = await openDates(page);
  await expect(
    dialog.getByRole("button", { name: `${ru.Baza.dates.from}: 07.03.2025` }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: `${ru.Baza.dates.to}: 13.03.2025` }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  const home = grid(page).getByRole("textbox", { name: ru.Baza.columns.home, exact: true });
  await typeUntil(home, "2,1", () =>
    expect(page).toHaveURL(/[?&]home=2%2C1(?:&|$)/, { timeout: 3_000 }),
  );
  const params = new URL(page.url()).searchParams;
  expect(params.get("period")).toBe("7d");
  expect(params.has("from") || params.has("to")).toBe(false);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  test("the date picker fits the screen, and touch picks days, a period and the reset", async ({
    page,
  }) => {
    await page.goto(`/baza?championshipId=${championship.id}&from=2025-03-10`);
    let dialog = await openDates(page, { tap: true });
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? Infinity)).toBeLessThanOrEqual(375);
    expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.y ?? 0) + (box?.height ?? Infinity)).toBeLessThanOrEqual(667);
    // One month only.
    await expect(dialog.getByRole("grid")).toHaveCount(1);

    await pickerDay(dialog, "2025-03-12").tap();
    await dialog.getByRole("button", { name: ru.Baza.dates.apply }).tap();
    await expect(page).toHaveURL(/[?&]from=2025-03-10&to=2025-03-12(?:&|$)/);
    await expect(datesButtonShowing(page, range("10.03.2025", "12.03.2025"))).toBeVisible();

    dialog = await openDates(page, { tap: true });
    await dialog.getByRole("button", { name: ru.Baza.dates.presets["7d"] }).tap();
    await expect(page).toHaveURL(/[?&]period=7d(?:&|$)/);
    await page.getByRole("button", { name: ru.Baza.dates.clear }).tap();
    await expect(page).not.toHaveURL(/[?&](?:period|from|to)=/);

    dialog = await openDates(page, { tap: true });
    await dialog.getByRole("button", { name: ru.Baza.dates.presets["3m"] }).tap();
    await expect(page).toHaveURL(/[?&]period=3m(?:&|$)/);
    dialog = await openDates(page, { tap: true });
    await dialog.getByRole("button", { name: ru.Baza.dates.reset }).tap();
    await expect(page).not.toHaveURL(/[?&](?:period|from|to)=/);
    await expect(datesButtonShowing(page, ru.Baza.dates.all)).toBeVisible();
  });
});

test("without a known zone the page shows times in UTC", async ({ page }) => {
  // As on a first visit, or without JS: no cookie names the browser's zone.
  await page.context().clearCookies({ name: "tz" });
  const res = await page.request.get(`/baza?championshipId=${championship.id}`);
  expect(res.status()).toBe(200);
  const html = await res.text();
  expect(html).toContain("10.03.2025, 22:30");
});

test("the page's filters are saved under a name, as the API keeps them", async ({
  page,
}, testInfo) => {
  const home = grid(page).getByRole("textbox", { name: ru.Baza.columns.home, exact: true });
  await typeUntil(home, "2,1", () =>
    expect(page).toHaveURL(/[?&]home=2%2C1(?:&|$)/, { timeout: 3_000 }),
  );
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(5);

  // Engines run at once as one user: each saves under its own name.
  const name = `E2E ${testInfo.project.name} ${Date.now()}`;
  const field = page.getByLabel(ru.Baza.save.name);
  await typeUntil(field, name, () => expect(field).toHaveValue(name, { timeout: 3_000 }));
  await page.getByRole("button", { name: ru.Baza.save.submit }).click();
  await expect(page.getByRole("status").filter({ hasText: name })).toHaveText(
    ru.Baza.save.saved.replace("{name}", name),
  );

  const res = await page.request.get(`${API_URL}/api/saved-filters`);
  expect(res.status()).toBe(200);
  const { filters } = (await res.json()) as SavedFilterPage;
  expect(filters.find((filter) => filter.name === name)?.state).toEqual({
    version: 1,
    filters: { championshipId: championship.id, home: "2,1" },
  });
});

test("an old twins link opens the corridor view with the odds it carries", async ({ page }) => {
  // The page had a twins mode once; its links name it, and its markets, still.
  await page.goto(`/baza?championshipId=${championship.id}&mode=twins&markets=home&home=2.1`);
  await waitForGrid(page);
  await expect(
    grid(page).getByRole("textbox", { name: ru.Baza.columns.home, exact: true }),
  ).toHaveValue("2.1");
  // The 2.1 odds filter, 2.1 up to 2.2, holds five matches; twins to the thousandth would be four.
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(5);
  // Championship, kickoff, match and score, then the odds: no column of row actions.
  await expect(grid(page).getByRole("columnheader")).toHaveCount(4 + matchGridColumns.length);
  // No mode links: one page of results has no navigation in the page's main part.
  await expect(page.getByRole("main").getByRole("navigation")).toHaveCount(0);
  await expect.poll(() => shownRows(page)).toEqual(await apiRows(page, ZONE));
  await expect.poll(() => shownSummary(page)).toEqual(await apiSummary(page));
  await expect(page.getByRole("button", { name: ru.Baza.save.submit })).toBeEnabled();
});

test("pages go forward, back and to the first one, each with its own rows, in the URL", async ({
  page,
}) => {
  const { pagingChampionship: paging } = bazaSeed;
  const PAGE_SIZE = 50;
  // The kickoffs of a page as the grid shows them: one match a day, newest first.
  const kickoffsOf = (index: number) =>
    Array.from({ length: Math.min(PAGE_SIZE, paging.matches - index * PAGE_SIZE) }, (_, at) =>
      formatDateTime(
        new Date(
          Date.parse(paging.firstKickoff) - (index * PAGE_SIZE + at) * 86_400_000,
        ).toISOString(),
        { locale: "ru", timeZone: ZONE },
      ),
    );
  const shownKickoffs = () =>
    grid(page)
      .locator("tbody tr[data-row]")
      .evaluateAll((rows) => rows.map((row) => row.querySelectorAll("td")[1]?.textContent ?? ""));
  const pages = page.getByRole("navigation", { name: ru.Baza.pages.label });
  const position = (current: number, total: number) =>
    page.getByText(`Страница ${current} из ${total}`, { exact: true });
  const link = (name: string) => pages.getByRole("link", { name, exact: true });
  const firstRow = grid(page).locator("tbody tr[data-row]").first();
  /**
   * The page shows the rows of page `index` (from 0) and its links; after a page turn, the
   * grid's top row is in sight.
   */
  const shows = async (index: number, { turned = true } = {}) => {
    await expect.poll(shownKickoffs).toEqual(kickoffsOf(index));
    if (turned) await expect(firstRow).toBeInViewport();
    const total = Math.ceil(paging.matches / PAGE_SIZE);
    await expect(position(index + 1, total)).toBeVisible();
    const last = index + 1 === total;
    await expect(link(ru.Baza.pages.next)).toHaveCount(last ? 0 : 1);
    await expect(link(ru.Baza.pages.previous)).toHaveCount(index === 0 ? 0 : 1);
    await expect(link(ru.Baza.pages.first)).toHaveCount(index === 0 ? 0 : 1);
  };
  /** Turns the page from the pager below the grid, as a reader at the last row would. */
  const turn = async (name: string) => {
    await link(name).scrollIntoViewIfNeeded();
    await expect(firstRow).not.toBeInViewport();
    const from = page.url();
    await link(name).click();
    await expect(page).not.toHaveURL(from);
  };

  // Shorter than the last page's 20 rows, so every pager sits out of sight of its top row.
  await page.setViewportSize({ width: 1280, height: 400 });
  // The end date keeps all seeded matches and opens the picker at their latest month.
  await page.goto(`/baza?championshipId=${paging.id}&to=2024-12-31`);
  await waitForGrid(page);
  await shows(0, { turned: false });
  const asOf = await page.locator("time[datetime]").first().getAttribute("datetime");

  await turn(ru.Baza.pages.next);
  await shows(1);
  await turn(ru.Baza.pages.next);
  await shows(2);
  const third = page.url();
  await turn(ru.Baza.pages.previous);
  await shows(1);
  await expect(page).toHaveURL(/[?&]before=/);
  // Every page of the search is read as of the first page's moment.
  await expect(page.locator("time[datetime]").first()).toHaveAttribute("datetime", asOf ?? "");
  const second = page.url();
  await turn(ru.Baza.pages.first);
  await shows(0);
  expect(new URL(page.url()).searchParams.get("asOf")).toBe(asOf);

  // The browser's Back returns to the page before, and a reload or shared link opens the same.
  await page.goBack();
  await expect(page).toHaveURL(second);
  await shows(1);
  await page.goBack();
  await expect(page).toHaveURL(third);
  await expect.poll(shownKickoffs).toEqual(kickoffsOf(2));
  await expect(position(3, 3)).toBeVisible();
  await page.goto(second);
  await waitForGrid(page);
  await shows(1, { turned: false });
  await page.reload();
  await waitForGrid(page);
  await shows(1, { turned: false });
  // Going back to the first page by previous offers neither previous nor first.
  await turn(ru.Baza.pages.previous);
  await shows(0);
  await expect(page).toHaveURL(/[?&]before=/);

  await turn(ru.Baza.pages.next);
  await shows(1);
  const dialog = await openDates(page);
  const applyDates = dialog.getByRole("button", { name: ru.Baza.dates.apply });
  await pickerDay(dialog, "2024-12-31").click();
  await applyDates.click();
  await expect(page).toHaveURL(/[?&]from=2024-12-31&to=2024-12-31(?:&|$)/);
  await expect(page).not.toHaveURL(/[?&](?:before|cursor)=/);
  await expect.poll(shownKickoffs).toEqual(kickoffsOf(0).slice(0, 1));
  await expect(position(1, 1)).toBeVisible();
  await expect(pages).toHaveCount(0);

  await openDates(page);
  await pickerDay(dialog, "2025-01-01").click();
  await applyDates.click();
  await expect(page).toHaveURL(/[?&]from=2025-01-01(?:&|$)/);
  await expect(page).not.toHaveURL(/[?&]to=/);
  await expect(grid(page).getByText(ru.DataGrid.empty, { exact: true })).toBeVisible();
  await expect(page.locator("time[datetime]").first()).toBeVisible();
  await expect(page.getByText(/^Страница \d+ из \d+$/)).toHaveCount(0);
  await expect(pages).toHaveCount(0);
});
