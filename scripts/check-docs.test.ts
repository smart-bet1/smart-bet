// Proves scripts/check-docs.mjs keeps the ADR register, the ADR files and both sides of every
// amendment in step.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const script = join(dirname(fileURLToPath(import.meta.url)), "check-docs.mjs");
let root: string | undefined;

function check(files: Record<string, string>) {
  root = mkdtempSync(join(tmpdir(), "check-docs-"));
  for (const [path, source] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), source);
  }
  const result = spawnSync(process.execPath, [script, root], { encoding: "utf8" });
  return { status: result.status, output: result.stdout + result.stderr };
}

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

const adr = (n: string, title: string, status: string, head = "") =>
  `# ADR-${n}: ${title}\n\n**Status:** ${status}\n**Date:** 2026-12-09\n**Deciders:** team\n${head}\n## Context\n\nText.\n`;

const BASE = "docs/adr/001-base.md";
const CHANGE = "docs/adr/002-change.md";

/** ADR-002 amends ADR-001, recorded on both sides and in the register. */
const good = {
  [BASE]: adr("001", "Base", "Accepted, amended by [ADR-002](002-change.md)"),
  [CHANGE]: adr("002", "Change", "Proposed", "\nAmends [ADR-001](001-base.md) section X.\n"),
  "docs/adr/README.md": [
    "| ADR | Title | Status | Amends | Amended by | Topics |",
    "|---|---|---|---|---|---|",
    "| [ADR-001](001-base.md) | Base | Accepted | — | ADR-002 | base |",
    "| [ADR-002](002-change.md) | Change | Proposed | ADR-001 | — | change |",
    "",
  ].join("\n"),
};

const register = (rows: string[]) =>
  [
    "| ADR | Title | Status | Amends | Amended by | Topics |",
    "|---|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");

describe("check-docs ADR register", () => {
  it("passes when the register, the files and both sides of an amendment agree", () => {
    const { status, output } = check(good);
    expect(output).toContain("check:docs ok");
    expect(status).toBe(0);
  });

  it.each([
    [
      "an amendment missing from the amended ADR's status line",
      { [BASE]: adr("001", "Base", "Accepted") },
      'ADR-001 "amended by" ADR-002 differs from the status line',
    ],
    [
      "an amendment the register records on one side only",
      {
        "docs/adr/README.md": register([
          "| [ADR-001](001-base.md) | Base | Accepted | — | — | base |",
          "| [ADR-002](002-change.md) | Change | Proposed | ADR-001 | — | change |",
        ]),
      },
      'ADR-002 amends ADR-001, but ADR-001 is not "amended by" ADR-002',
    ],
    [
      'an "amended by" with no matching amends',
      {
        "docs/adr/README.md": register([
          "| [ADR-001](001-base.md) | Base | Accepted | — | ADR-002 | base |",
          "| [ADR-002](002-change.md) | Change | Proposed | — | — | change |",
        ]),
      },
      'ADR-001 is "amended by" ADR-002, but ADR-002 does not amend ADR-001',
    ],
    [
      "an amending ADR that does not link what it amends",
      { [CHANGE]: adr("002", "Change", "Proposed", "\nChanges the base.\n") },
      "amends ADR-001 per docs/adr/README.md but does not link it at its top",
    ],
    [
      "a status that differs from the file",
      { [CHANGE]: adr("002", "Change", "Accepted", "\nAmends [ADR-001](001-base.md).\n") },
      'ADR-002 status "Proposed" differs',
    ],
    [
      "a title that differs from the file",
      { [CHANGE]: adr("002", "Another change", "Proposed", "\nAmends [ADR-001](001-base.md).\n") },
      'ADR-002 title "Change" differs',
    ],
    [
      "an ADR file missing from the register",
      { "docs/adr/003-new.md": adr("003", "New", "Proposed") },
      "ADR-003 (docs/adr/003-new.md) is missing",
    ],
    [
      "a register row with no file",
      {
        "docs/adr/README.md": `${good["docs/adr/README.md"]}| [ADR-009](009-gone.md) | Gone | Accepted | — | — | x |\n`,
      },
      "ADR-009 is listed but has no file",
    ],
    [
      "a heading whose number differs from the file name",
      { [CHANGE]: adr("003", "Change", "Proposed", "\nAmends [ADR-001](001-base.md).\n") },
      'first heading is not "# ADR-002: <title>"',
    ],
  ])("fails on %s", (_case, changed, message) => {
    const { status, output } = check({ ...good, ...changed });
    expect(status).toBe(1);
    expect(output).toContain(message);
  });

  it("fails when ADRs exist without a register", () => {
    const { [`docs/adr/README.md`]: _register, ...withoutRegister } = good;
    const { status, output } = check(withoutRegister);
    expect(status).toBe(1);
    expect(output).toContain("docs/adr/README.md: missing");
  });
});
