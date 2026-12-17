import { expect, type Page, type Request, test } from "@playwright/test";
import ru from "../messages/ru.json" with { type: "json" };
import { adminSeed } from "../playwright.config.ts";

// The data health screen over the seeded test database: the import job's last success and its
// failure with the stored error, and the stale warning (the API calls data stale after 1 s).

/**
 * Signs in and waits for the API's answer, however long a cold `next dev` takes to compile the
 * auth route. A click before hydration submits the form natively (a page reload) instead of
 * sending the API request, so the form is filled and submitted again until the request goes out.
 */
async function signIn(page: Page) {
  await page.goto("/sign-in");
  let sent: Request | undefined;
  await expect(async () => {
    await page.getByLabel(ru.Access.fields.email).fill(adminSeed.admin.email);
    await page.getByLabel(ru.Access.fields.password).fill(adminSeed.admin.password);
    // Awaited together: if the click throws (a native submit reloads the page), the wait is
    // still handled, so its later timeout cannot fail the test as an unhandled rejection.
    [sent] = await Promise.all([
      page.waitForRequest("**/api/auth/sign-in/email", { timeout: 2_000 }),
      page.getByRole("button", { name: ru.Access.signIn.submit }).click(),
    ]);
  }).toPass({ intervals: [1_000, 2_000], timeout: 20_000 });
  expect((await sent?.response())?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: ru.AdminHome.title, exact: true })).toBeVisible();
}

test("the data health screen shows the jobs' states and the stale warning", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: ru.AdminHome.dataHealthLink }).click();
  await expect(page.getByRole("heading", { name: ru.DataHealth.title, exact: true })).toBeVisible();

  // Next's route announcer is an alert too, so the warning is found by its title.
  await expect(
    page.getByRole("alert").filter({ hasText: ru.DataHealth.stale.title }),
  ).toBeVisible();

  const jobs = page.getByRole("table", { name: ru.DataHealth.jobs.title });
  const job = jobs.getByRole("row").filter({ hasText: "fixtures.import-collected-odds" });
  await expect(job).toHaveCount(1);
  // The failure came after the success, so the job is failing, and both runs are shown.
  await expect(job).toContainText(ru.DataHealth.jobs.health.failing);
  await expect(job).toContainText(adminSeed.jobError);
  const cells = job.getByRole("cell");
  await expect(cells.nth(2)).not.toHaveText(ru.DataHealth.jobs.none);
  await expect(cells.nth(4)).not.toHaveText(ru.DataHealth.jobs.unscheduled);

  for (const section of [
    ru.DataHealth.counts.title,
    ru.DataHealth.imports.title,
    ru.DataHealth.refusals.title,
  ])
    await expect(page.getByRole("heading", { name: section })).toBeVisible();
});

test("the beta overview links to operational details and the new-feedback inbox", async ({
  page,
}) => {
  await signIn(page);
  const text = ru.BetaOverview;
  const overview = page.getByRole("region", { name: text.title });
  await expect(overview).toBeVisible();
  await expect(overview.getByRole("link", { name: text.freshness })).toHaveAttribute(
    "href",
    "/data-health",
  );
  await expect(overview.getByText(text.stale)).toBeVisible();
  for (const name of [text.signedIn, text.pendingInvites])
    await expect(overview.getByRole("link", { name })).toHaveAttribute("href", "/users");
  const appliedFilters = overview.locator("dl > div").filter({
    has: page.getByText(text.appliedFilters, { exact: true }),
  });
  await expect(appliedFilters).toBeVisible();
  await expect(appliedFilters.locator("dd")).toHaveText([/^\d[\d\s]*$/]);

  await overview.getByRole("link", { name: text.newFeedback }).click();
  await expect(page).toHaveURL(/\/feedback\?status=new$/);
  await expect(page.getByRole("heading", { name: ru.Feedback.title, exact: true })).toBeVisible();
});

test("the data health page without a session shows sign-in", async ({ page }) => {
  await page.goto("/data-health");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: ru.DataHealth.title, exact: true })).toHaveCount(
    0,
  );
});
