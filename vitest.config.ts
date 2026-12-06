import { configDefaults, defineConfig } from "vitest/config";

// Integration tests use the smartbet_test database from docker-compose.yml (CI runs the same
// container), never a DATABASE_URL from the shell or .env: those point at development data.
const testDatabaseUrl = "postgres://smartbet:smartbet@localhost:5432/smartbet_test";

export default defineConfig({
  test: {
    projects: [
      {
        // One place keeps *.int.test.ts out of unit runs: they need PostgreSQL.
        test: {
          name: "unit",
          include: ["{apps,packages}/*/src/**/*.test.{ts,tsx}"],
          exclude: [...configDefaults.exclude, "**/*.int.test.ts"],
        },
      },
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
