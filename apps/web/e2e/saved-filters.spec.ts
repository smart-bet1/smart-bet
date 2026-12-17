import { expect, type Locator, type Page, test } from "@playwright/test";
import type { SavedFilter } from "@smart-bet/contracts";
import { TIME_ZONE_COOKIE } from "../src/lib/time-zone.ts";
import { bazaSeed, E2E_API_PORT } from "./baza-data.ts";
import { datesButtonShowing, openDates, ru, signIn } from "./support.ts";

// "Мои фильтры" against the real API and the seeded test database (playwright.config.ts): a
// filter saved in База is listed with its conditions, opens in База on the same matches, and is
// renamed and deleted through the API. Engines run at once as one user, so each test names its
// filters uniquely and looks only at them.

const { championship, user } = bazaSeed;
const API_URL = `http://127.0.0.1:${E2E_API_PORT}`;
const WEB_ORIGIN = "http://127.0.0.1:3100";
const ZONE = "Europe/Moscow";
test.use({ timezoneId: ZONE });

const grid = (page: Page) => page.getByRole("table", { name: ru.Baza.gridLabel });

/** Each shown row as "home – away score", in order, once the grid has rows. */
async function shownRows(page: Page): Promise<string[]> {
  await expect(grid(page).locator("tbody tr[data-row]")).not.toHaveCount(0);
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
 * Acts and waits for its effect, acting again if it never came: text typed or a click made before
 * React hydrates the server-rendered page is lost.
 */
async function until(act: () => Promise<void>, effect: () => Promise<void>) {
  await expect(async () => {
    await act();
    await effect();
  }).toPass({ intervals: [1_000, 2_000], timeout: 20_000 });
}

const uniqueName = (label: string, project: string) =>
  `E2E ${label} ${project} ${Date.now()} ${Math.random().toString(36).slice(2, 6)}`;

/** Saves a filter through the API, as web's server action would. */
async function saveThroughApi(
  page: Page,
  name: string,
  filters: SavedFilter["state"]["filters"] = { championshipId: championship.id, draw: "3,1" },
): Promise<SavedFilter> {
  const res = await page.request.post(`${API_URL}/api/saved-filters`, {
    headers: { origin: WEB_ORIGIN },
    data: {
      name,
      mode: "corridor",
      state: { version: 1, filters },
    },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as SavedFilter;
}

const item = (page: Page, name: string): Locator =>
  page
    .getByRole("list", { name: ru.SavedFilters.listLabel })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });

test.beforeEach(async ({ page }) => {
  await signIn(page, user);
  // The zone's cookie up front: the page's own refresh that sets it would read the list again,
  // and drop a filter a test deletes behind its back.
  await page
    .context()
    .addCookies([{ name: TIME_ZONE_COOKIE, value: ZONE, url: WEB_ORIGIN, sameSite: "Lax" }]);
});

test("a filter saved in База is listed with its conditions and opens on the same matches", async ({
  page,
}, testInfo) => {
  // The days are the browser's: the filter keeps them as instants of Moscow's midnights.
  const direct = `/baza?championshipId=${championship.id}&from=2025-03-02&to=2025-03-08&home=2,1`;
  await page.goto(direct);
  // The zone cookie is already set, so the first render is in Moscow.
  await expect(
    grid(page).getByRole("columnheader", { name: ru.Baza.columns.kickoff, exact: true }),
  ).toBeVisible();
  const expected = await shownRows(page);
  expect(expected.length).toBeGreaterThan(0);

  const name = uniqueName("list", testInfo.project.name);
  const field = page.getByLabel(ru.Baza.save.name);
  await until(
    () => field.fill(name),
    () => expect(field).toHaveValue(name, { timeout: 2_000 }),
  );
  await page.getByRole("button", { name: ru.Baza.save.submit }).click();
  await expect(page.getByRole("status").filter({ hasText: name })).toBeVisible();

  // The link beside the save form; the header links to the same page.
  await page.getByRole("main").getByRole("link", { name: ru.Baza.save.myFilters }).click();
  await expect(page).toHaveURL(/\/saved-filters$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(ru.SavedFilters.title);
  const conditions = item(page, name).getByRole("list", {
    name: ru.SavedFilters.conditions.label.replace("{name}", name),
  });
  await expect(conditions.getByRole("listitem")).toHaveText([
    `${ru.Baza.columns.home} 2.1`,
    ru.SavedFilters.conditions.championship,
    "Начало: 02.03.2025 – 08.03.2025",
  ]);

  await item(page, name).getByRole("link", { name: ru.SavedFilters.open }).click();
  await expect(page).toHaveURL(
    `/baza?championshipId=${championship.id}&from=2025-03-02&to=2025-03-08&home=2%2C1`,
  );
  await expect.poll(() => shownRows(page)).toEqual(expected);
});

test("exact saved kickoff bounds stay active through an odds edit and can be cleared", async ({
  page,
}, testInfo) => {
  // The range cuts out the seeded matches on both endpoints' calendar days.
  const from = "2025-03-03T18:27:31.123Z";
  const to = "2025-03-07T17:59:41.456Z";
  const name = uniqueName("exact kickoff", testInfo.project.name);
  await saveThroughApi(page, name, { championshipId: championship.id, from, to });
  await page.goto("/saved-filters");
  await item(page, name).getByRole("link", { name: ru.SavedFilters.open }).click();

  const exactSearch = (url: URL) =>
    url.pathname === "/baza" &&
    url.searchParams.get("championshipId") === championship.id &&
    url.searchParams.get("from") === from &&
    url.searchParams.get("to") === to;
  await expect(page).toHaveURL(exactSearch);
  const exactLabel = "с 03.03.2025, 21:27:31,123 до 07.03.2025, 20:59:41,456 (не включая)";
  await expect(datesButtonShowing(page, exactLabel)).toBeVisible();
  const rows = grid(page).locator("tbody tr[data-row]");
  await expect(rows).toHaveCount(3);

  const home = grid(page).getByRole("textbox", { name: ru.Baza.columns.home, exact: true });
  await until(
    async () => {
      await home.fill("");
      await home.fill("2,1");
    },
    () =>
      expect(page).toHaveURL((url) => url.searchParams.get("home") === "2,1", {
        timeout: 3_000,
      }),
  );
  await expect(page).toHaveURL(exactSearch);
  await expect(datesButtonShowing(page, exactLabel)).toBeVisible();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Beta FC – Gamma FC");

  await page.setViewportSize({ width: 360, height: 800 });
  const exactButton = datesButtonShowing(page, exactLabel);
  const label = exactButton.getByText(exactLabel, { exact: true });
  await expect(label).toBeVisible();
  expect(
    await label.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return (
        box.left >= 0 &&
        box.right <= window.innerWidth &&
        element.scrollWidth <= element.clientWidth
      );
    }),
  ).toBe(true);
  await exactButton.press("Enter");
  const calendar = page.getByRole("dialog", { name: ru.Baza.dates.dialog });
  await calendar.getByRole("button", { name: ru.Baza.dates.reset, exact: true }).press("Enter");
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/baza" &&
      url.searchParams.get("championshipId") === championship.id &&
      url.searchParams.get("home") === "2,1" &&
      !url.searchParams.has("from") &&
      !url.searchParams.has("to"),
  );
  await expect(datesButtonShowing(page, ru.Baza.dates.all)).toBeVisible();
  await expect(datesButtonShowing(page, ru.Baza.dates.all)).toBeFocused();
  await expect(home).toHaveValue("2,1");
  await expect(rows).toHaveCount(5);
});

test("a filter saved with a rolling period keeps it, and opens on the days through today", async ({
  page,
}, testInfo) => {
  await page.goto(`/baza?championshipId=${championship.id}&period=ytd`);
  // Today in the browser's zone, as the page resolves the period.
  const today = new Intl.DateTimeFormat("ru-RU", { timeZone: ZONE }).format(new Date());
  const shownDays = async () => {
    await expect(datesButtonShowing(page, ru.Baza.dates.chosen.ytd)).toBeVisible();
    const dialog = await openDates(page);
    await expect(
      dialog.getByRole("button", { name: `${ru.Baza.dates.from}: 01.01.${today.slice(6)}` }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: `${ru.Baza.dates.to}: ${today}` }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  };
  await shownDays();

  const name = uniqueName("period", testInfo.project.name);
  const field = page.getByLabel(ru.Baza.save.name);
  await until(
    () => field.fill(name),
    () => expect(field).toHaveValue(name, { timeout: 2_000 }),
  );
  await page.getByRole("button", { name: ru.Baza.save.submit }).click();
  await expect(page.getByRole("status").filter({ hasText: name })).toBeVisible();
  const res = await page.request.get(`${API_URL}/api/saved-filters?limit=100`);
  const { filters } = (await res.json()) as { filters: SavedFilter[] };
  // The period itself, not the days it covered today.
  expect(filters.find((filter) => filter.name === name)?.state).toEqual({
    version: 1,
    filters: { championshipId: championship.id, period: "ytd" },
  });

  await page.goto("/saved-filters");
  const conditions = item(page, name).getByRole("list", {
    name: ru.SavedFilters.conditions.label.replace("{name}", name),
  });
  await expect(conditions.getByRole("listitem")).toHaveText([
    ru.SavedFilters.conditions.championship,
    ru.SavedFilters.conditions.kickoffPeriod.replace(
      "{period}",
      ru.SavedFilters.conditions.periods.ytd,
    ),
  ]);
  await item(page, name).getByRole("link", { name: ru.SavedFilters.open }).click();
  await expect(page).toHaveURL(`/baza?championshipId=${championship.id}&period=ytd`);
  await shownDays();
});

test("a filter is renamed in place and deleted after confirming", async ({ page }, testInfo) => {
  const name = uniqueName("rename", testInfo.project.name);
  const renamed = `${name} new`;
  await saveThroughApi(page, name);
  await page.goto("/saved-filters");

  const rename = page.getByRole("button", {
    name: ru.SavedFilters.rename.openLabel.replace("{name}", name),
  });
  const field = item(page, name).getByRole("textbox", {
    name: ru.SavedFilters.rename.name,
    exact: true,
  });
  await until(
    () => rename.click(),
    () => expect(field).toBeVisible({ timeout: 2_000 }),
  );
  // Cancelling closes the form and gives focus back to the button that opened it.
  await item(page, name).getByRole("button", { name: ru.SavedFilters.rename.cancel }).click();
  await expect(field).toBeHidden();
  await expect(rename).toBeFocused();

  await rename.click();
  await field.fill(renamed);
  await item(page, name).getByRole("button", { name: ru.SavedFilters.rename.submit }).click();
  await expect(item(page, renamed)).toBeVisible();
  await expect(item(page, name)).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: ru.SavedFilters.rename.openLabel.replace("{name}", renamed),
    }),
  ).toBeFocused();
  await expect(
    item(page, renamed).getByText(ru.SavedFilters.rename.done.replace("{name}", renamed)),
  ).toBeVisible();

  await page.reload();
  await expect(item(page, renamed)).toBeVisible();
  const remove = page.getByRole("button", {
    name: ru.SavedFilters.delete.openLabel.replace("{name}", renamed),
  });
  const dialog = page.getByRole("dialog", {
    name: ru.SavedFilters.delete.title.replace("{name}", renamed),
  });
  await until(
    () => remove.click(),
    () => expect(dialog).toBeVisible({ timeout: 2_000 }),
  );
  // Cancelling keeps the filter.
  await dialog.getByRole("button", { name: ru.SavedFilters.delete.cancel }).click();
  await expect(dialog).toBeHidden();
  await expect(item(page, renamed)).toBeVisible();

  await remove.click();
  await dialog.getByRole("button", { name: ru.SavedFilters.delete.confirm }).click();
  // The open dialog hides the list from the accessibility tree: the list counts only after it.
  await expect(dialog).toBeHidden();
  await expect(item(page, renamed)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();

  const res = await page.request.get(`${API_URL}/api/saved-filters?limit=100`);
  const { filters } = (await res.json()) as { filters: SavedFilter[] };
  expect(filters.map((filter) => filter.name)).not.toContain(renamed);
});

test("renaming a filter deleted elsewhere says it is gone", async ({ page }, testInfo) => {
  const name = uniqueName("gone", testInfo.project.name);
  const { id } = await saveThroughApi(page, name);
  await page.goto("/saved-filters");
  const rename = page.getByRole("button", {
    name: ru.SavedFilters.rename.openLabel.replace("{name}", name),
  });
  const field = item(page, name).getByRole("textbox", {
    name: ru.SavedFilters.rename.name,
    exact: true,
  });
  await until(
    () => rename.click(),
    () => expect(field).toBeVisible({ timeout: 2_000 }),
  );

  const deleted = await page.request.delete(`${API_URL}/api/saved-filters/${id}`, {
    headers: { origin: WEB_ORIGIN, "content-type": "application/json" },
  });
  expect(deleted.status()).toBe(204);

  await field.fill(`${name} new`);
  await item(page, name).getByRole("button", { name: ru.SavedFilters.rename.submit }).click();
  await expect(item(page, name).getByRole("alert")).toHaveText(
    ru.SavedFilters.change.errors.notFound,
  );
});
