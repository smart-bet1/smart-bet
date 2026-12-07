import { defineConfig, devices } from "@playwright/test";

// Smoke tests of the admin app in all three engines (docs/adr/007-admin-app.md, "Enforcement").
// They need no API: without a session the admin check sends every page to sign-in.

// Not 3002: a `pnpm dev` there may serve another checkout, and web's tests use 3100. A taken port
// fails the run. Next allows one dev server per directory, so stop a `pnpm dev` here first.
const HOST = "127.0.0.1";
const PORT = 3102;
const BASE_URL = `http://${HOST}:${PORT}`;
const CI = process.env.CI !== undefined && process.env.CI !== "";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: CI,
  // A retry would hide a flaky test: this suite proves cross-engine behaviour, so it must not.
  retries: 0,
  workers: CI ? 2 : 4,
  reporter: [["list"], ["html", { open: "never" }]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    command: `pnpm exec next dev --hostname ${HOST} --port ${PORT}`,
    // A tested page: readiness then depends only on what the tests cover.
    url: `${BASE_URL}/sign-in`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: { NEXT_TELEMETRY_DISABLED: "1" },
  },
});
