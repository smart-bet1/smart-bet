import { defineConfig, devices } from "@playwright/test";

// Smoke tests of critical UI paths in all three engines (ADR-003, "Testing").
// They run against `next dev`: the /dev/ui showcase pages they cover render only outside
// production, and `next build` and `next start` always run as production.

const PORT = 3000;
const BASE_URL = `http://localhost:${PORT}`;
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
    command: `pnpm exec next dev --port ${PORT}`,
    // Waiting on a showcase route compiles it before the first test needs it.
    url: `${BASE_URL}/dev/ui/rates`,
    reuseExistingServer: !CI,
    timeout: 180_000,
    env: { NEXT_TELEMETRY_DISABLED: "1" },
  },
});
