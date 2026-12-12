import { expect, type Locator, type Page, type Request, type Response } from "@playwright/test";
import ru from "../messages/ru.json" with { type: "json" };

// UI text comes from the catalogue, so a copy change does not break the tests.
export { ru };

/**
 * Opens a /dev/ui page and waits for React to hydrate it: the theme toggle presses an option
 * only on the client, and controls used before hydration would lose their input.
 */
export async function gotoHydrated(page: Page, path: string): Promise<void> {
  await page.goto(path);
  const themes = page.getByRole("group", { name: ru.DevUiPage.themeLabel });
  await expect(themes.getByRole("button", { pressed: true })).toHaveCount(1);
}

// WebKit on macOS follows the Safari default: Tab skips buttons and Option+Tab reaches every
// control, as a Safari keyboard user would press. Other engines and platforms use plain Tab.
function tabKey(browserName: string): string {
  return browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
}

/** Moves focus with Tab, as a keyboard user would, until the target has it. */
export async function tabTo(
  page: Page,
  browserName: string,
  target: Locator,
  maxPresses = 40,
): Promise<void> {
  for (let press = 0; press < maxPresses; press += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(tabKey(browserName));
  }
  throw new Error(`Tab did not reach the target in ${maxPresses} presses`);
}

/**
 * Repeats an action until the browser sends `POST path`, and returns the request's response.
 * An action taken before React hydrates the page is lost (a click does nothing, or submits the
 * form natively), so it is repeated, but never once the request has gone out.
 */
export async function untilPosted(
  page: Page,
  path: string,
  act: (sent: () => boolean) => Promise<void>,
): Promise<Response | null | undefined> {
  let sent: Request | undefined;
  const capture = (request: Request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === path) sent ??= request;
  };
  page.on("request", capture);
  try {
    await expect(async () => {
      if (sent) return;
      await act(() => sent !== undefined);
      await expect.poll(() => sent, { timeout: 2_000 }).toBeDefined();
    }).toPass({ intervals: [1_000, 2_000], timeout: 20_000 });
  } finally {
    page.off("request", capture);
  }
  return sent?.response();
}

/** Signs in and waits for the account page. */
export async function signIn(page: Page, user: { email: string; password: string }): Promise<void> {
  await page.goto("/sign-in");
  const response = await untilPosted(page, "/api/auth/sign-in/email", async (sent) => {
    await page.getByLabel(ru.Access.fields.email).fill(user.email, { timeout: 3_000 });
    await page.getByLabel(ru.Access.fields.password).fill(user.password, { timeout: 3_000 });
    if (!sent())
      await page.getByRole("button", { name: ru.Access.signIn.submit }).click({ timeout: 8_000 });
  });
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/account$/);
}

/** База's date button, whatever choice it shows. */
export const datesButton = (page: Page): Locator =>
  page.getByRole("button", { name: new RegExp(`^${ru.Baza.dates.name}: `) });

/** База's date button showing `label`, e.g. ru.Baza.dates.all. */
export const datesButtonShowing = (page: Page, label: string): Locator =>
  page.getByRole("button", { name: `${ru.Baza.dates.name}: ${label}`, exact: true });

/**
 * Opens База's date picker by a click, or a tap with `tap`, and returns its dialog. A click
 * before React hydrates the page does nothing, so it is repeated until the dialog shows.
 */
export async function openDates(page: Page, { tap = false } = {}): Promise<Locator> {
  const dialog = page.getByRole("dialog", { name: ru.Baza.dates.dialog });
  await expect(async () => {
    if (!(await dialog.isVisible())) {
      const button = datesButton(page);
      await (tap ? button.tap({ timeout: 3_000 }) : button.click({ timeout: 3_000 }));
    }
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass({ intervals: [1_000, 2_000], timeout: 20_000 });
  return dialog;
}

/** A day of the open date picker's month, `YYYY-MM-DD`. */
export const pickerDay = (dialog: Locator, day: string): Locator =>
  dialog.locator(`td[data-day="${day}"] button`);
