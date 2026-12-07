import { defineConfig, devices } from "@playwright/test";

// Smoke tests of critical UI paths in all three engines
// (docs/adr/003-architecture-principles.md, "Testing"). They run against `next dev`: the /dev/ui
// showcase pages they cover render only outside production, and `next start` always is one.

// Not 3000: a `pnpm dev` there may serve another checkout. A taken port fails the run. An IPv4
// address, not localhost: browsers resolve localhost differently and could reach another server.
// Next allows one dev server per directory, so stop a `pnpm dev` in this checkout first.
const HOST = "127.0.0.1";
const PORT = 3100;
const BASE_URL = `http://${HOST}:${PORT}`;
const CI = process.env.CI !== undefined && process.env.CI !== "";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: CI,
  // A retry would hide a flaky test: this suite proves cross-engine behaviour, so it must not.
  retries: 0,
  // `next dev` compiles each route on first request; more workers would only wait on it.
  workers: CI ? 2 : 4,
  reporter: [["list"], ["html", { open: "never" }]],
  // `next dev` compiles on demand and Firefox is slow on 1,000 DOM rows; CI runners are slower.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  globalSetup: "./e2e/warm-up.ts",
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
    // A tested page, not the home page: readiness then depends only on what the tests cover.
    url: `${BASE_URL}/dev/ui/rates`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: { NEXT_TELEMETRY_DISABLED: "1" },
  },
});
