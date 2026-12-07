import { expect, type Locator, type Page } from "@playwright/test";
import messages from "../messages/ru.json" with { type: "json" };

// UI text comes from the catalogue, so a copy change does not break the tests.
export const ru = messages;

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
