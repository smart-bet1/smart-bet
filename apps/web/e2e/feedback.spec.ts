import { expect, test } from "@playwright/test";
import { gotoHydrated, ru, tabTo } from "./support.ts";

// The feedback dialog on /dev/ui/feedback, where nobody is signed in: it opens and closes from
// the keyboard, keeps focus inside, and sending ends in the signed-out message.

test.beforeEach(async ({ page }) => {
  await gotoHydrated(page, "/dev/ui/feedback");
});

test("the feedback dialog works from the keyboard", async ({ page, browserName }) => {
  const open = page.getByRole("button", { name: ru.Feedback.open, exact: true });
  await tabTo(page, browserName, open);
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: ru.Feedback.title });
  await expect(dialog).toBeVisible();
  const text = dialog.getByLabel(ru.Feedback.text);
  await expect(text).toBeFocused();
  await expect(dialog.getByRole("button", { name: ru.Feedback.submit })).toBeDisabled();

  await page.keyboard.type("Фильтр сбрасывается");
  await dialog.getByLabel(ru.Feedback.category).selectOption(ru.Feedback.categories.idea);
  await dialog.getByRole("button", { name: ru.Feedback.submit }).click();
  await expect(dialog.getByRole("alert")).toHaveText(ru.Feedback.errors.signedOut);
  // An unsent draft is kept for another try.
  await expect(text).toHaveValue("Фильтр сбрасывается");

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
});
