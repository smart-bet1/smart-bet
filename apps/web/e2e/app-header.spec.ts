import { expect, type Page, test } from "@playwright/test";
import { bazaSeed } from "./baza-data.ts";
import { ru, signIn, untilPosted } from "./support.ts";

// The header of every signed-in page against the real API (playwright.config.ts): it links the
// signed-in pages, marks the current one, and signs out. Signed-out pages have none.

const { user } = bazaSeed;
const header = (page: Page) => page.getByRole("banner");
const nav = (page: Page) => header(page).getByRole("navigation", { name: ru.AppHeader.navigation });

test("the header links the signed-in pages and signs out", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(header(page)).toHaveCount(0);
  await signIn(page, user);
  await expect(header(page).getByText(ru.AppHeader.brand)).toBeVisible();
  await expect(nav(page).getByRole("link", { name: ru.AppHeader.links.account })).toHaveAttribute(
    "aria-current",
    "page",
  );

  await nav(page).getByRole("link", { name: ru.AppHeader.links.baza }).click();
  await expect(page).toHaveURL(/\/baza$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(ru.Baza.title);
  await expect(nav(page).getByRole("link", { name: ru.AppHeader.links.baza })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(
    nav(page).getByRole("link", { name: ru.AppHeader.links.account }),
  ).not.toHaveAttribute("aria-current");
  // The e2e API runs with savedFilters on.
  await expect(
    nav(page).getByRole("link", { name: ru.AppHeader.links.savedFilters }),
  ).toBeVisible();

  const signOut = header(page).getByRole("button", { name: ru.Access.account.signOut });
  const response = await untilPosted(page, "/api/auth/sign-out", () =>
    signOut.click({ timeout: 5_000 }),
  );
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(header(page)).toHaveCount(0);

  // The session has ended: a signed-in page sends the visitor back to sign-in.
  await page.goto("/baza");
  await expect(page).toHaveURL(/\/sign-in$/);
});
