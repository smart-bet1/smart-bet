// Enforce the runtime and transitional schema boundaries from ADR-011.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMA = "odds_collector";
// "odds_collector:capture:<id>" is an imported record's source_record value, not the schema.
const NAMES_RAW_SCHEMA = /\bodds_collector\b(?!:)/;
const RAW_ALLOWED = [
  "packages/core/src/modules/fixtures/infrastructure/odds-collector/",
  "infra/",
  "docs/",
  "scripts/odds-collector-boundary.test.ts",
];

const files = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
  {
    cwd: repo,
    encoding: "utf8",
  },
)
  .split("\0")
  .filter(Boolean);

const naming = (pattern: RegExp) =>
  files.filter((file) => {
    try {
      return readFileSync(join(repo, file), "utf8").match(pattern) !== null;
    } catch {
      return false; // deleted in the working tree, or a directory entry such as a submodule
    }
  });

it(`names ${SCHEMA} only in the import adapter, infra/ and docs`, () => {
  expect(
    naming(NAMES_RAW_SCHEMA).filter(
      (file) => !RAW_ALLOWED.some((prefix) => file.startsWith(prefix)),
    ),
  ).toEqual([]);
});

it("finds the adapter, so the check is not vacuous", () => {
  expect(naming(NAMES_RAW_SCHEMA)).toContain(
    "packages/core/src/modules/fixtures/infrastructure/odds-collector/reader.ts",
  );
});

it("keeps the versioned schema inside the canonical reader boundary", () => {
  const infrastructure = "packages/core/src/modules/fixtures/infrastructure/";
  const adapter = `${infrastructure}canonical-read.ts`;
  const allowed = [adapter, `${infrastructure}prisma-collector-read.int.test.ts`];
  const uses = naming(/\bodds_read_v\d+\b/);
  expect(uses).toContain(adapter);
  expect(
    uses.filter(
      (file) => !allowed.includes(file) && !file.startsWith("infra/") && !file.startsWith("docs/"),
    ),
  ).toEqual([]);
});

it("keeps the collector storage and queue out of Smart Bet application code", () => {
  const internal = naming(/\bodds_(data|collector_jobs)\b/);
  expect(
    internal.filter((file) => !file.startsWith("infra/") && !file.startsWith("docs/")),
  ).toEqual([]);
});
