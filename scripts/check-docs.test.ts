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

  it("ignores a note after a semicolon in a status line", () => {
    const { status, output } = check({
      ...good,
      [BASE]: adr(
        "001",
        "Base",
        "Accepted, amended by [ADR-002](002-change.md);\n[ADR-009](009-x.md) fills a gap it left",
      ),
      "docs/adr/009-x.md": adr("009", "X", "Proposed"),
      "docs/adr/README.md": `${good["docs/adr/README.md"]}| [ADR-009](009-x.md) | X | Proposed | — | — | x |\n`,
    });
    expect(output).toContain("check:docs ok");
    expect(status).toBe(0);
  });

  it("reads a status line that wraps, and a superseded ADR", () => {
    const { status, output } = check({
      ...good,
      [BASE]: adr("001", "Base", "Accepted, amended by\n[ADR-002](002-change.md)"),
      "docs/adr/003-old.md": adr("003", "Old", "Superseded by [ADR-002](002-change.md)"),
      "docs/adr/README.md": `${good["docs/adr/README.md"]}| [ADR-003](003-old.md) | Old | Superseded by [ADR-002](002-change.md) | — | — | old |\n`,
    });
    expect(output).toContain("check:docs ok");
    expect(status).toBe(0);
  });

  it.each([
    [
      "names its target",
      "\nAmends [ADR-001](001-base.md) section X.\n",
      "amends ADR-001, but docs/adr/README.md does not list it for ADR-002",
    ],
    [
      "says it amends",
      "\nThis amends the base, [ADR-001](001-base.md), in one place.\n",
      "says it amends another ADR, but docs/adr/README.md lists none for ADR-002",
    ],
    [
      "writes a bare amends",
      "\nThis amends ADR-001 (see [ADR-001](001-base.md)).\n",
      "amends ADR-001, but docs/adr/README.md does not list it for ADR-002",
    ],
  ])("fails when an ADR's top %s but nothing records it", (_case, head, message) => {
    const { status, output } = check({
      [BASE]: adr("001", "Base", "Accepted"),
      [CHANGE]: adr("002", "Change", "Proposed", head),
      "docs/adr/README.md": register([
        "| [ADR-001](001-base.md) | Base | Accepted | — | — | base |",
        "| [ADR-002](002-change.md) | Change | Proposed | — | — | change |",
      ]),
    });
    expect(status).toBe(1);
    expect(output).toContain(message);
  });

  it("fails when one target of an amends list goes unrecorded", () => {
    const { status, output } = check({
      ...good,
      "docs/adr/003-more.md": adr(
        "003",
        "More",
        "Proposed",
        "\nAmends:\n\n- [ADR-001](001-base.md) section X;\n- [ADR-002](002-change.md) section Y.\n\nIt changes nothing else.\n",
      ),
      [CHANGE]: adr(
        "002",
        "Change",
        "Proposed, amended by [ADR-003](003-more.md)",
        "\nAmends [ADR-001](001-base.md) section X.\n",
      ),
      "docs/adr/README.md": register([
        "| [ADR-001](001-base.md) | Base | Accepted | — | ADR-002 | base |",
        "| [ADR-002](002-change.md) | Change | Proposed | ADR-001 | ADR-003 | change |",
        "| [ADR-003](003-more.md) | More | Proposed | ADR-002 | — | more |",
      ]),
    });
    expect(status).toBe(1);
    expect(output).toContain("amends ADR-001, but docs/adr/README.md does not list it for ADR-003");
  });

  it("fails when a row links another ADR's file", () => {
    const { status, output } = check({
      ...good,
      "docs/adr/README.md": good["docs/adr/README.md"].replace(
        "[ADR-001](001-base.md)",
        "[ADR-001](002-change.md)",
      ),
    });
    expect(status).toBe(1);
    expect(output).toContain("ADR-001 links 002-change.md, not its own file");
  });

  it("fails when an ADR amends one that has no file", () => {
    const { status, output } = check({
      ...good,
      "docs/adr/README.md": good["docs/adr/README.md"].replace(
        "| ADR-001 | — | change |",
        "| ADR-001, ADR-007 | — | change |",
      ),
    });
    expect(status).toBe(1);
    expect(output).toContain("ADR-002 amends ADR-007, which has no file");
  });

  it("does not count an ADR's own status links as linking what it amends", () => {
    const { status, output } = check({
      [BASE]: adr("001", "Base", "Accepted, amended by [ADR-002](002-change.md)"),
      [CHANGE]: adr("002", "Change", "Accepted, amended by [ADR-001](001-base.md)"),
      "docs/adr/README.md": register([
        "| [ADR-001](001-base.md) | Base | Accepted | ADR-002 | ADR-002 | base |",
        "| [ADR-002](002-change.md) | Change | Accepted | ADR-001 | ADR-001 | change |",
      ]),
    });
    expect(status).toBe(1);
    expect(output).toContain(
      "docs/adr/001-base.md: amends ADR-002 per docs/adr/README.md but does not link it at its top",
    );
  });

  it("fails when amendments are listed in another order than the status line", () => {
    const { status, output } = check({
      [BASE]: adr(
        "001",
        "Base",
        "Accepted, amended by [ADR-003](003-more.md), [ADR-002](002-change.md)",
      ),
      "docs/adr/003-more.md": adr("003", "More", "Proposed", "\nAmends [ADR-001](001-base.md).\n"),
      "docs/adr/README.md": register([
        "| [ADR-001](001-base.md) | Base | Accepted | — | ADR-002, ADR-003 | base |",
        "| [ADR-002](002-change.md) | Change | Proposed | ADR-001 | — | change |",
        "| [ADR-003](003-more.md) | More | Proposed | ADR-001 | — | more |",
      ]),
    });
    expect(status).toBe(1);
    expect(output).toContain('ADR-001 "amended by" ADR-002, ADR-003 differs from the status line');
  });

  it("fails when ADRs exist without a register", () => {
    const { "docs/adr/README.md": _register, ...withoutRegister } = good;
    const { status, output } = check(withoutRegister);
    expect(status).toBe(1);
    expect(output).toContain("docs/adr/README.md: missing");
  });
});
