import { expect, type Locator, type Page, type Request, test } from "@playwright/test";
import { displayProfit } from "@smart-bet/analytics";
import { type MatchSummary, matchGridColumns, type SavedFilterPage } from "@smart-bet/contracts";
import { apiQueryOf, bazaSearchFrom, summaryQueryOf } from "../src/features/baza/view.ts";
import { bazaSeed, E2E_API_PORT } from "./baza-data.ts";
import { ru } from "./support.ts";

// База against the real API and the seeded test database (playwright.config.ts): filters typed
// into the grid show exactly the rows the API returns for the same query, and live in the URL; the
// summary above the grid is the API's summary for the same filters.

const { championship, teams, user } = bazaSeed;
const API_URL = `http://127.0.0.1:${E2E_API_PORT}`;
// Every seeded match of the championship; one kicks off at 22:30 UTC on 10 March 2025.
const MATCH_COUNT = 9;
const kickoffHeader = (timeZone: string) => ru.Baza.columns.kickoff.replace("{timeZone}", timeZone);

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

const summaryCards = (page: Page, label = ru.CorridorSummary.label) =>
  page.getByRole("region", { name: label, exact: true }).locator('[data-slot="rate-card"]');

/** Each summary card as "title|value|sample count|small", the matches card first. */
async function shownSummary(page: Page, label?: string): Promise<string[]> {
  return summaryCards(page, label).evaluateAll((cards) =>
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
  const query = new URLSearchParams({ ...summaryQueryOf(search, ZONE), asOf: asOf ?? "" });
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

// Twins mode (GLOSSARY, "Exact twins", "Single-market twins"): the seed gives Alpha FC – Beta FC
// (8 March) and Delta FC – Beta FC (1 March) the same 1X2 prices; four matches have a home price
// of 2.100 to the thousandth.
const modeLink = (page: Page, mode: "corridor" | "twins") =>
  page.getByRole("navigation", { name: ru.Baza.mode.label }).getByRole("link", {
    name: ru.Baza.mode[mode],
    exact: true,
  });
const marketsSelect = (page: Page) => page.getByLabel(ru.Baza.mode.markets, { exact: true });
const TWINS_SUMMARY = ru.Baza.summary.twinsLabel;

test("switching modes keeps the filters, each summary is the API's, and the URL restores them", async ({
  page,
}) => {
  const home = grid(page).getByRole("textbox", { name: ru.Baza.columns.home, exact: true });
  await typeUntil(home, "2,1", () =>
    expect(page).toHaveURL(/[?&]home=2%2C1(?:&|$)/, { timeout: 3_000 }),
  );
  const over = grid(page).getByRole("textbox", { name: ru.Baza.columns.over2_5, exact: true });
  await typeUntil(over, "9", () =>
    expect(page).toHaveURL(/[?&]over2_5=9(?:&|$)/, { timeout: 3_000 }),
  );
  await over.fill("");
  await expect(page).not.toHaveURL(/over2_5=/);
  await typeUntil(over, "2,9", () =>
    expect(page).toHaveURL(/[?&]over2_5=2%2C9(?:&|$)/, { timeout: 3_000 }),
  );
  // The switch says which value it drops: twins compare 1X2 only.
  await expect(page.getByText(ru.Baza.mode.willDrop.split("{columns}")[0] ?? "")).toContainText(
    ru.Baza.columns.over2_5,
  );
  const corridor = await apiSummary(page);
  await expect.poll(() => shownSummary(page)).toEqual(corridor);

  await modeLink(page, "twins").click();
  await expect(page).toHaveURL(/[?&]mode=twins(?:&|$)/);
  await expect(page).not.toHaveURL(/over2_5=/);
  await expect(page).toHaveURL(new RegExp(`[?&]championshipId=${championship.id}(?:&|$)`));
  await expect(modeLink(page, "twins")).toHaveAttribute("aria-current", "page");
  // 1X2 needs a draw and an away value: until then every match is listed and there is no summary.
  await expect(
    page.getByRole("status").filter({ hasText: ru.Baza.mode.missing.split("{columns}")[0] ?? "" }),
  ).toContainText(`${ru.Baza.columns.draw}, ${ru.Baza.columns.away}`);
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(MATCH_COUNT);
  await expect(summaryCards(page, TWINS_SUMMARY)).toHaveCount(0);
  await expect(
    grid(page).getByRole("textbox", { name: ru.Baza.columns.over2_5, exact: true }),
  ).toHaveCount(0);

  await expect(async () => {
    await marketsSelect(page).selectOption("home");
    await expect(page).toHaveURL(/[?&]markets=home(?:&|$)/, { timeout: 3_000 });
  }).toPass({ intervals: [1_000, 2_000], timeout: 20_000 });
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(4);
  const rows = await apiRows(page, ZONE);
  await expect.poll(() => shownRows(page)).toEqual(rows);
  const twins = await apiSummary(page);
  await expect.poll(() => shownSummary(page, TWINS_SUMMARY)).toEqual(twins);
  expect(twins).not.toEqual(corridor);
  await expect(page.getByRole("button", { name: ru.Baza.save.submit })).toBeDisabled();
  await expect(page.getByText(ru.Baza.save.twinsHint)).toBeVisible();

  await page.reload();
  await waitForGrid(page);
  await expect(modeLink(page, "twins")).toHaveAttribute("aria-current", "page");
  await expect(marketsSelect(page)).toHaveValue("home");
  await expect(
    grid(page).getByRole("textbox", { name: ru.Baza.columns.home, exact: true }),
  ).toHaveValue("2,1");
  expect(await shownRows(page)).toEqual(rows);
  expect(await shownSummary(page, TWINS_SUMMARY)).toEqual(twins);

  await modeLink(page, "corridor").click();
  await expect(page).not.toHaveURL(/mode=|markets=/);
  await expect(grid(page).locator("tbody tr[data-row]")).toHaveCount(5);
  await expect.poll(() => shownSummary(page)).toEqual(await apiSummary(page));
});

test("the twins row action finds a match's seeded twins", async ({ page }) => {
  const model = grid(page).locator("tbody tr[data-row]", { hasText: "Alpha FC" }).filter({
    hasText: "2:1",
  });
  await expect(model).toHaveCount(1);
  // A click before React commits the hydration does nothing: click until the URL changes.
  await expect(async () => {
    await model
      .getByRole("button", {
        name: ru.Baza.twins.action.replace("{home}", "Alpha FC").replace("{away}", "Beta FC"),
      })
      .click();
    await expect(page).toHaveURL(/[?&]mode=twins&home=2\.1&draw=2\.6&away=3\.9(?:&|$)/, {
      timeout: 3_000,
    });
  }).toPass({ intervals: [1_000, 2_000], timeout: 20_000 });
  const expected = ["Alpha FC – Beta FC 2:1", "Delta FC – Beta FC 1:0"];
  await expect.poll(() => shownRows(page)).toEqual(expected);
  expect(await apiRows(page, ZONE)).toEqual(expected);
  await expect.poll(() => shownSummary(page, TWINS_SUMMARY)).toEqual(await apiSummary(page));
  await expect(page.getByRole("heading", { name: chartTitle("home") })).toBeVisible();
});

test("the twins row action of a match without a price on the market says why and does nothing", async ({
  page,
}) => {
  const url = `/baza?championshipId=${championship.id}&mode=twins&markets=asianAway0`;
  await page.goto(url);
  await waitForGrid(page);
  const row = grid(page).locator("tbody tr[data-row]", { hasText: "04.03.2025" });
  const action = row.getByRole("button", {
    name: ru.Baza.twins.action.replace("{home}", "Alpha FC").replace("{away}", "Delta FC"),
  });
  await expect(action).toHaveAttribute("aria-disabled", "true");
  await expect(action).toHaveAccessibleDescription(ru.Baza.twins.noPrice);
  await action.click({ force: true });
  await page.waitForTimeout(1_000);
  expect(new URL(page.url()).search).toBe(new URL(url, "http://web").search);
});
