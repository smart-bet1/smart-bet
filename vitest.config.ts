import { defineConfig } from "vitest/config";

// Integration tests use the smartbet_test database from docker-compose.yml (CI runs the same
// container), never the DATABASE_URL from .env: that one holds development data.
const testDatabaseUrl = "postgres://smartbet:smartbet@localhost:5432/smartbet_test";

export default defineConfig({
  test: {
    projects: [
      "apps/*",
      "packages/*",
      { test: { name: "repo", include: ["scripts/**/*.test.ts"] } },
      {
        test: {
          name: "integration",
          include: ["{apps,packages}/*/src/**/*.int.test.ts"],
          globalSetup: ["scripts/integration-setup.ts"],
          env: { DATABASE_URL: testDatabaseUrl },
        },
      },
    ],
    passWithNoTests: true,
  },
});
