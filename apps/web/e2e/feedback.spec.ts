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

test("feedback from the grid carries the grid's filter state", async ({ page, browserName }) => {
  await gotoHydrated(page, "/dev/ui/grid?perf=virtual");
  const grid = page.getByRole("table", { name: ru.DevUiGridPage.gridLabel });
  await grid.getByRole("textbox", { name: ru.DevUiGridPage.columns.win1, exact: true }).fill("2.1");

  const open = page.getByRole("button", { name: ru.Feedback.open, exact: true });
  await tabTo(page, browserName, open);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: ru.Feedback.title });
  await dialog.getByLabel(ru.Feedback.text).fill("Не тот коэффициент");

  // The server action's request carries the draft the dialog built. This reads Next's encoding of
  // server-action arguments (a JSON array), so a Next upgrade that changes it breaks this line.
  const sent = page.waitForRequest(
    (request) => request.method() === "POST" && request.headers()["next-action"] !== undefined,
  );
  await dialog.getByRole("button", { name: ru.Feedback.submit }).click();
  const [draft] = JSON.parse((await sent).postData() ?? "[]") as [
    { context: { filters: unknown; url: string } },
  ];
  expect(draft.context.url).toBe("/dev/ui/grid?perf=virtual");
  expect(draft.context.filters).toEqual({ filters: { win1: "2.1" }, sorting: [] });
  await expect(dialog.getByRole("alert")).toHaveText(ru.Feedback.errors.signedOut);
});

// /dev/ui/feedback?send=demo swaps in a stand-in action that succeeds after 1.5 s.
test.describe("a successful send", () => {
  test.beforeEach(async ({ page }) => {
    await gotoHydrated(page, "/dev/ui/feedback?send=demo");
  });

  test("while the dialog is open: it shows and announces that the report was sent", async ({
    page,
  }) => {
    await page.getByRole("button", { name: ru.Feedback.open, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: ru.Feedback.title });
    await dialog.getByLabel(ru.Feedback.text).fill("Идея: фильтр по погоде");
    await dialog.getByRole("button", { name: ru.Feedback.submit }).click();
    await expect(dialog.getByRole("button", { name: ru.Feedback.sending })).toBeDisabled();

    await expect(dialog.getByRole("status")).toHaveText(ru.Feedback.sent);
    await expect(dialog.getByLabel(ru.Feedback.text)).toHaveCount(0);
    await dialog.getByRole("button", { name: ru.Feedback.close }).last().click();

    // The next report starts empty.
    await page.getByRole("button", { name: ru.Feedback.open, exact: true }).click();
    await expect(dialog.getByLabel(ru.Feedback.text)).toHaveValue("");
  });

  test("after the dialog was closed: the page announces it and the form starts empty", async ({
    page,
  }) => {
    const open = page.getByRole("button", { name: ru.Feedback.open, exact: true });
    await open.click();
    const dialog = page.getByRole("dialog", { name: ru.Feedback.title });
    await dialog.getByLabel(ru.Feedback.text).fill("Ошибка в счёте матча");
    await dialog.getByLabel(ru.Feedback.category).selectOption(ru.Feedback.categories.data);
    await dialog.getByRole("button", { name: ru.Feedback.submit }).click();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await expect(page.getByRole("status")).toHaveText(ru.Feedback.sent);
    await open.click();
    await expect(dialog.getByLabel(ru.Feedback.text)).toHaveValue("");
    await expect(dialog.getByLabel(ru.Feedback.category)).toHaveValue("");
    await expect(dialog.getByRole("status")).toHaveText("");
  });
});
