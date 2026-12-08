import { expect, test } from "@playwright/test";
import ru from "../messages/ru.json" with { type: "json" };

// UI text comes from the catalogue, so a copy change does not break the tests.

test("the sign-in page renders its form", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: ru.Access.signIn.title })).toBeVisible();
  await expect(page.getByLabel(ru.Access.fields.email)).toBeVisible();
  await expect(page.getByLabel(ru.Access.fields.password)).toBeVisible();
  await expect(page.getByRole("button", { name: ru.Access.signIn.submit })).toBeVisible();
});

test("an admin page without a session shows sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: ru.Access.signIn.title })).toBeVisible();
  await expect(page.getByRole("heading", { name: ru.AdminHome.title, exact: true })).toHaveCount(0);
});

test("the users page without a session shows sign-in", async ({ page }) => {
  await page.goto("/users");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: ru.Access.signIn.title })).toBeVisible();
  await expect(page.getByRole("heading", { name: ru.Users.title, exact: true })).toHaveCount(0);
});

test("the audit page without a session shows sign-in", async ({ page }) => {
  await page.goto("/audit");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: ru.Access.signIn.title })).toBeVisible();
  await expect(page.getByRole("heading", { name: ru.Audit.title, exact: true })).toHaveCount(0);
});

test("the feedback inbox without a session shows sign-in", async ({ page }) => {
  await page.goto("/feedback");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: ru.Access.signIn.title })).toBeVisible();
  await expect(page.getByRole("heading", { name: ru.Feedback.title, exact: true })).toHaveCount(0);
});
