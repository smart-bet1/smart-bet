import { expect, type Page, type Request, test } from "@playwright/test";
import { bazaSeed } from "./baza-data.ts";
import { ru } from "./support.ts";

// The header of every signed-in page against the real API (playwright.config.ts): it links the
// signed-in pages, marks the current one, and signs out. Signed-out pages have none.

const { user } = bazaSeed;
const header = (page: Page) => page.getByRole("banner");
const nav = (page: Page) => header(page).getByRole("navigation", { name: ru.AppHeader.navigation });

async function signIn(page: Page) {
  await page.goto("/sign-in");
  await expect(header(page)).toHaveCount(0);
  await page.getByLabel(ru.Access.fields.email).fill(user.email);
  await page.getByLabel(ru.Access.fields.password).fill(user.password);
  await page.getByRole("button", { name: ru.Access.signIn.submit }).click();
  await expect(page).toHaveURL(/\/account$/);
}

test("the header links the signed-in pages and signs out", async ({ page }) => {
  await signIn(page);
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

  // A click before hydration does nothing, so click until the sign-out request goes out.
  let sent: Request | undefined;
  const capture = (request: Request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/auth/sign-out")
      sent ??= request;
  };
  page.on("request", capture);
  try {
    await expect(async () => {
      if (!sent)
        await header(page)
          .getByRole("button", { name: ru.Access.account.signOut })
          .click({ timeout: 5_000 });
      await expect.poll(() => sent, { timeout: 2_000 }).toBeDefined();
    }).toPass({ intervals: [1_000, 2_000], timeout: 20_000 });
  } finally {
    page.off("request", capture);
  }
  expect((await sent?.response())?.status()).toBe(200);
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(header(page)).toHaveCount(0);

  // The session has ended: a signed-in page sends the visitor back to sign-in.
  await page.goto("/baza");
  await expect(page).toHaveURL(/\/sign-in$/);
});
