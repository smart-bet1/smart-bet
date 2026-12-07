// Proves Biome's noProcessEnv stays off only where biome.json allows process.env: the config
// locations of the backend, web and admin, tool configuration files and scripts
// (docs/adr/007-admin-app.md, "Enforcement"). Runs the real biome.json in a temporary copy.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const biome = join(repo, "node_modules/.bin/biome");

const CASES: { file: string; allowed: boolean }[] = [
  { file: "packages/core/src/platform/config/config.ts", allowed: true },
  { file: "apps/web/src/config.ts", allowed: true },
  { file: "apps/admin/src/config.ts", allowed: true },
  { file: "apps/admin/playwright.config.ts", allowed: true },
  { file: "scripts/tool.ts", allowed: true },
  { file: "apps/admin/src/features/access/admin-gate.ts", allowed: false },
  { file: "apps/admin/src/app/page.tsx", allowed: false },
  { file: "apps/web/src/flags.ts", allowed: false },
  { file: "packages/web-platform/src/session.ts", allowed: false },
  { file: "packages/core/src/modules/access/index.ts", allowed: false },
];

let root: string;
let flagged: Set<string>;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "no-process-env-"));
  const config = JSON.parse(readFileSync(join(repo, "biome.json"), "utf8"));
  delete config.$schema;
  delete config.plugins;
  config.vcs = { enabled: false };
  writeFileSync(join(root, "biome.json"), JSON.stringify(config));
  for (const { file } of CASES) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), "export const port = process.env.PORT;\n");
  }
  const run = spawnSync(
    biome,
    // Not --only=style/noProcessEnv: it turns the rule on everywhere, overrides included.
    ["lint", "--reporter=json", "--max-diagnostics=none", "."],
    { cwd: root, encoding: "utf8" },
  );
  const report = JSON.parse(run.stdout) as {
    diagnostics: { category: string; location: { path: string } }[];
  };
  flagged = new Set(
    report.diagnostics
      .filter((d) => d.category === "lint/style/noProcessEnv")
      .map((d) => d.location.path),
  );
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("noProcessEnv", () => {
  it.each(CASES)("$file: allowed $allowed", ({ file, allowed }) => {
    expect(flagged.has(file)).toBe(!allowed);
  });
});
