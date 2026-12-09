// Proves scripts/check-lint-infos.mjs fails on an info-level Biome diagnostic and passes clean code.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const script = join(dirname(fileURLToPath(import.meta.url)), "check-lint-infos.mjs");
let dir: string | undefined;

function check(source: string) {
  // Outside the repo, with its own config, so Biome lints it with the recommended rules only.
  dir = mkdtempSync(join(tmpdir(), "check-lint-infos-"));
  writeFileSync(join(dir, "biome.json"), "{}");
  writeFileSync(join(dir, "probe.ts"), source);
  const result = spawnSync(process.execPath, [script, "probe.ts"], { cwd: dir, encoding: "utf8" });
  return { status: result.status, output: result.stdout + result.stderr };
}

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("check-lint-infos", () => {
  it("fails on an info-level suggestion and names the rule and line", () => {
    const { status, output } = check('const o = { a: 1 };\nexport const v = o["a"];\n');
    expect(status).toBe(1);
    expect(output).toContain("probe.ts:2 lint/complexity/useLiteralKeys");
  });

  it("passes code with no suggestions", () => {
    const { status, output } = check("const o = { a: 1 };\nexport const v = o.a;\n");
    expect(output).toContain("check-lint-infos ok");
    expect(status).toBe(0);
  });
});
