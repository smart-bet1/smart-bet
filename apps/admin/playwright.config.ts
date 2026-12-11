import { defineConfig, devices } from "@playwright/test";

// Smoke tests of the admin app in all three engines (docs/adr/007-admin-app.md, "Enforcement").
// Signed out, the admin check sends every page to sign-in; the signed-in tests use an API over
// the test database only (never the development one), seeded with an admin and job states.

// Not 3002: a `pnpm dev` there may serve another checkout, and web's tests use 3100. A taken port
// fails the run. Next allows one dev server per directory, so stop a `pnpm dev` here first.
/**
 * What the signed-in tests sign in with, and the error of the seeded failed import run. The API's
 * seed (apps/api/e2e/admin-seed.ts) writes it before the API starts, so both read one source.
 */
export const adminSeed = {
  admin: { email: "admin-e2e@example.com", password: "admin e2e password" },
  jobError: "e2e: odds-collector unreachable",
} as const;

const HOST = "127.0.0.1";
const PORT = 3102;
const BASE_URL = `http://${HOST}:${PORT}`;
// The API's own port, not web's 3101, so the two suites never share an API.
const E2E_API_PORT = 3103;
const API_URL = `http://${HOST}:${E2E_API_PORT}`;
const TEST_DATABASE_URL = "postgres://smartbet:smartbet@localhost:5432/smartbet_test";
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
  webServer: [
    {
      // The seed holds no single quote, so it passes through the shell as one argument.
      command: `pnpm --silent --filter @smart-bet/core db:migrate && node e2e/admin-seed.ts --seed '${JSON.stringify(adminSeed)}' && node src/main.ts`,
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
        // Another host than admin's, as the API requires; nothing runs there in these tests.
        WEB_ORIGIN: "http://localhost:3100",
        ADMIN_ORIGIN: BASE_URL,
        MAIL_TRANSPORT: "log",
        // Every test signs in, and admin reports one local client for all of them.
        AUTH_RATE_LIMIT_SIGN_IN_MAX: "1000",
        FLAG_ACCOUNTS: "true",
        FLAG_BETA_OVERVIEW: "true",
        // Any imported data is older than a second, so the stale warning always shows.
        DATA_STALE_AFTER_SECONDS: "1",
      },
    },
    {
      command: `pnpm exec next dev --hostname ${HOST} --port ${PORT}`,
      // A tested page: readiness then depends only on what the tests cover.
      url: `${BASE_URL}/sign-in`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: { NEXT_TELEMETRY_DISABLED: "1", API_URL },
    },
  ],
});
