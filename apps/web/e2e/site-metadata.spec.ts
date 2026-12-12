import { expect, type Page, test } from "@playwright/test";
import { TIME_ZONE_COOKIE } from "../src/lib/time-zone.ts";
import { bazaSeed } from "./baza-data.ts";
import { ru, signIn } from "./support.ts";

// Every page names itself in the tab as "<page> — Smart Bet", the site carries its description,
// and the favicon and Apple touch icon the page links to are served.

const titled = (name: string) => ru.Metadata.pageTitle.replace("{page}", name);

async function expectTitle(page: Page, path: string, name: string) {
  await page.goto(path);
  await expect(page).toHaveTitle(titled(name));
}

test("signed-out pages are titled with their names", async ({ page }) => {
  await expectTitle(page, "/sign-in", ru.Access.signIn.title);
  await expectTitle(page, "/forgot-password", ru.Access.forgotPassword.title);
  await expectTitle(page, "/invite", ru.Access.invite.title);
  await expectTitle(page, "/reset-password", ru.Access.resetPassword.title);
  await expectTitle(page, "/no-such-page", ru.NotFound.title);
});

test("signed-in pages are titled with their names", async ({ page }) => {
  await signIn(page, bazaSeed.user);
  await expect(page).toHaveTitle(titled(ru.AppHeader.links.account));
  // With the browser's zone already in its cookie, a page does not refresh itself on first load
  // and cut off the next navigation.
  const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  await page.context().addCookies([{ name: TIME_ZONE_COOKIE, value: zone, url: page.url() }]);
  await expectTitle(page, "/baza", ru.Baza.title);
  await expectTitle(page, "/saved-filters", ru.SavedFilters.title);
});

test("the site has its description and serves the icons it links to", async ({ page, request }) => {
  await page.goto("/sign-in");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    ru.Metadata.description,
  );
  for (const rel of ["icon", "apple-touch-icon"]) {
    const href = await page.locator(`link[rel="${rel}"]`).first().getAttribute("href");
    expect(href, rel).toBeTruthy();
    const response = await request.get(new URL(href ?? "", page.url()).toString());
    expect(response.status(), rel).toBe(200);
    expect(response.headers()["content-type"], rel).toMatch(/^image\//);
  }
});
