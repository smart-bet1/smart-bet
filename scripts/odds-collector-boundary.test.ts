// Only the import adapter knows the ingestion service's tables
// (docs/adr/011-odds-collector-ingestion.md, "Enforcement"): the schema name may appear in that
// adapter (which holds the test copy of the table definitions), in infra/ grants and in docs.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMA = "odds_collector";
// "odds_collector:capture:<id>" is an imported record's source_record value, not the schema.
const NAMES_SCHEMA = /\bodds_collector\b(?!:)/;
const ALLOWED = [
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

const naming = files.filter((file) => {
  try {
    return readFileSync(join(repo, file), "utf8").match(NAMES_SCHEMA) !== null;
  } catch {
    return false; // deleted in the working tree, or a directory entry such as a submodule
  }
});

it(`names ${SCHEMA} only in the import adapter, infra/ and docs`, () => {
  expect(naming.filter((file) => !ALLOWED.some((prefix) => file.startsWith(prefix)))).toEqual([]);
});

it("finds the adapter, so the check is not vacuous", () => {
  expect(naming).toContain(
    "packages/core/src/modules/fixtures/infrastructure/odds-collector/reader.ts",
  );
});
