// Vitest globalSetup for the "integration" project: applies every migration to the test
// database once per run, the same way `pnpm db:migrate` does for development.
import { execFileSync } from "node:child_process";
import type { TestProject } from "vitest/node";

export default function setup(project: TestProject) {
  execFileSync("pnpm", ["--silent", "db:migrate"], {
    env: { ...process.env, DATABASE_URL: project.config.env.DATABASE_URL },
    stdio: "inherit",
  });
}
