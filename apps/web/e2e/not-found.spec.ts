import { expect, type Page, test } from "@playwright/test";
import { bazaSeed } from "./baza-data.ts";
import { ru, signIn } from "./support.ts";

// The app's 404 page: an unknown URL answers 404 with a Russian page whose link leads to База,
// through sign-in for a signed-out visitor.

const UNKNOWN = "/no-such-page";

async function openUnknown(page: Page) {
  const response = await page.goto(UNKNOWN);
  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle(ru.Metadata.pageTitle.replace("{page}", ru.NotFound.title));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(ru.NotFound.title);
  return page.getByRole("link", { name: ru.NotFound.toBaza });
}

test("an unknown URL shows the Russian 404 page, whose link opens База", async ({ page }) => {
  await signIn(page, bazaSeed.user);
  await (await openUnknown(page)).click();
  await expect(page).toHaveURL(/\/baza$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(ru.Baza.title);
});

test("a signed-out visitor following the 404 page's link is asked to sign in", async ({ page }) => {
  await (await openUnknown(page)).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});
