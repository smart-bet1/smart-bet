import { defineConfig, devices } from "@playwright/test";
import { bazaSeed, E2E_API_PORT } from "./e2e/baza-data.ts";

// Smoke tests of critical UI paths in all three engines
// (docs/adr/003-architecture-principles.md, "Testing"). They run against `next dev`: the /dev/ui
// showcase pages they cover render only outside production, and `next start` always is one.

// Not 3000: a `pnpm dev` there may serve another checkout. A taken port fails the run. An IPv4
// address, not localhost: browsers resolve localhost differently and could reach another server.
// Next allows one dev server per directory, so stop a `pnpm dev` in this checkout first.
const HOST = "127.0.0.1";
const PORT = 3100;
const BASE_URL = `http://${HOST}:${PORT}`;
// The API the signed-in tests use: its own port, over the test database only (never the
// development one), with the flags those pages need. It migrates and seeds that database first.
const API_URL = `http://${HOST}:${E2E_API_PORT}`;
const TEST_DATABASE_URL = "postgres://smartbet:smartbet@localhost:5432/smartbet_test";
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
  webServer: [
    {
      // The seed holds no single quote, so it passes through the shell as one argument.
      command: `pnpm --silent --filter @smart-bet/core db:migrate && node e2e/seed.ts --seed '${JSON.stringify(bazaSeed)}' && node src/main.ts`,
      cwd: "../api",
      url: `${API_URL}/health`,
      // Warnings and errors only (LOG_LEVEL), so a failed seed or start says why.
      stdout: "pipe",
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        NODE_ENV: "development",
        DATABASE_URL: TEST_DATABASE_URL,
        API_PORT: String(E2E_API_PORT),
        LOG_LEVEL: "warn",
        WEB_ORIGIN: BASE_URL,
        // Another host than web's, as the API requires; nothing runs there in these tests.
        ADMIN_ORIGIN: "http://localhost:3102",
        MAIL_TRANSPORT: "log",
        // Every test signs in, and web reports one local client for all of them.
        AUTH_RATE_LIMIT_SIGN_IN_MAX: "1000",
        FLAG_ACCOUNTS: "true",
        FLAG_BETA_OVERVIEW: "true",
        FLAG_MATCH_GRID: "true",
        FLAG_SAVED_FILTERS: "true",
        // Below the seeded championship's nine matches and above a team's three, so the База
        // summary tests see both a sample that is small and one that is not.
        SMALL_SAMPLE_THRESHOLD: "5",
      },
    },
    {
      command: `pnpm exec next dev --hostname ${HOST} --port ${PORT}`,
      // A tested page, not the home page: readiness then depends only on what the tests cover.
      url: `${BASE_URL}/dev/ui/rates`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: { NEXT_TELEMETRY_DISABLED: "1", API_URL },
    },
  ],
});
