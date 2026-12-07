import { expect, type Locator, type Page, test } from "@playwright/test";
import { gotoHydrated, ru, tabTo } from "./support.ts";

// The small-sample flag of Rate on /dev/ui/rates: a Radix tooltip that also opens on click,
// because Radix alone opens only on hover and focus and closes on click.

async function firstFlag(page: Page): Promise<{ flag: Locator; hint: string }> {
  const flag = page.getByRole("button", { name: ru.Rate.smallSample, exact: true }).first();
  // The hint is also the flag's always-present description; the tooltip must show the same text.
  const hintId = await flag.getAttribute("aria-describedby");
  expect(hintId).not.toBeNull();
  const hint = (await page.locator(`[id="${hintId}"]`).textContent()) ?? "";
  expect(hint).not.toBe("");
  return { flag, hint };
}

test.beforeEach(async ({ page }) => {
  await gotoHydrated(page, "/dev/ui/rates");
});

test("the small-sample tooltip opens on click and closes on Escape", async ({ page }) => {
  const { flag, hint } = await firstFlag(page);
  const tooltip = page.getByRole("tooltip");
  await expect(tooltip).toHaveCount(0);

  // A mouse click also hovers, which opens a Radix tooltip; Radix then closes it on click, so
  // the tooltip stays open only if the flag's own click handler opens it.
  await flag.click();
  await expect(tooltip).toHaveText(hint);

  await page.keyboard.press("Escape");
  await expect(tooltip).toHaveCount(0);
});

test("the small-sample tooltip opens from the keyboard and closes on Escape", async ({
  page,
  browserName,
}) => {
  const { flag, hint } = await firstFlag(page);
  const tooltip = page.getByRole("tooltip");

  // Reaching the flag with Tab opens the hint.
  await tabTo(page, browserName, flag);
  await expect(tooltip).toHaveText(hint);
  await page.keyboard.press("Escape");
  await expect(tooltip).toHaveCount(0);
  await expect(flag).toBeFocused();

  // Enter and Space on the focused flag open it again.
  for (const key of ["Enter", "Space"]) {
    await page.keyboard.press(key);
    await expect(tooltip).toHaveText(hint);
    await page.keyboard.press("Escape");
    await expect(tooltip).toHaveCount(0);
  }
});
