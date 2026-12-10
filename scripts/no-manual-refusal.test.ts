import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repo = dirname(fileURLToPath(new URL("../biome.json", import.meta.url)));
const biome = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");
const moduleDir = "packages/core/src/modules/example";
const violation = "if (error instanceof BlockRefused) return;";

const violations = {
  "block.ts": violation,
  "nested/invite.ts":
    'if (error instanceof InviteRefused && error.problem === "accountExists") return;',
  "until.ts": "if (error instanceof AccessUntilInvalid) return;",
  "entitlement.ts": "if (!(error instanceof AccessChangeRefused)) throw error;",
  "feedback.ts": "if (error instanceof FeedbackStatusRefused) return;",
  "base.ts": "if (error instanceof Refusal) return;",
  "future.ts": "if (error instanceof errors.NewActionRefused) return;",
};

const permitted = {
  [`${moduleDir}/application/use-case.ts`]: violation,
  [`${moduleDir}/cli/command.ts`]: violation,
  "apps/api/src/invite-command.ts": "if (error instanceof InviteRefused) return;",
  "packages/core/src/platform/http/refusal.ts": "if (error instanceof Refusal) return;",
  [`${moduleDir}/http2/routes.ts`]: violation,
  [`${moduleDir}/http/limit.ts`]: "if (error instanceof SavedFilterLimitReached) return;",
  [`${moduleDir}/http/mapper.ts`]:
    "return refusalResponse(c, error, onRefusal(BlockRefused, rules));",
};

let root: string;

function fixture(path: string, code: string) {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    `export function route() {\n  try {\n    action();\n  } catch (error) {\n    ${code}\n  }\n}\n`,
  );
}

function lint(...paths: string[]) {
  const run = spawnSync(
    process.execPath,
    [
      biome,
      "lint",
      "--vcs-enabled=false",
      "--reporter=json",
      "--max-diagnostics=none",
      "--only=plugin",
      ...paths,
    ],
    { cwd: root, encoding: "utf8" },
  );
  if (run.error) throw run.error;
  if (!run.stdout) throw new Error(`Biome did not produce a report: ${run.stderr}`);
  const report = JSON.parse(run.stdout) as {
    diagnostics: { category: string; location: { path: string } }[];
  };
  return {
    status: run.status,
    paths: report.diagnostics
      .filter((d) => d.category === "plugin")
      .map((d) => d.location.path.replaceAll("\\", "/"))
      .sort(),
  };
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "no-manual-refusal-"));
  cpSync(join(repo, "biome.json"), join(root, "biome.json"));
  cpSync(join(repo, "biome-plugins"), join(root, "biome-plugins"), { recursive: true });

  for (const [name, code] of Object.entries(violations)) {
    fixture(`${moduleDir}/http/${name}`, code);
  }
  for (const [path, code] of Object.entries(permitted)) {
    fixture(path, code);
  }
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("no-manual-refusal", () => {
  it("reports manual checks of the shared base, legacy refusals and future *Refused names", () => {
    const paths = Object.keys(violations).map((name) => `${moduleDir}/http/${name}`);
    expect(lint(...paths)).toEqual({ status: 1, paths: paths.sort() });
  });

  it("allows other errors, mapper calls, and checks outside module HTTP", () => {
    expect(lint(...Object.keys(permitted))).toEqual({ status: 0, paths: [] });
  });
});
