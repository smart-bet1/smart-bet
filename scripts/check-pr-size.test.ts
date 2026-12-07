// Proves scripts/check-pr-size.mjs counts changed files against the base and enforces the limit.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const script = join(dirname(fileURLToPath(import.meta.url)), "check-pr-size.mjs");
let root: string | undefined;

function git(...args: string[]) {
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    cwd: root,
    stdio: "ignore",
  });
}

/** A repo whose HEAD changes `count` files (plus `extra`) on top of a base commit. */
function branch(count: number, extra: string[] = []) {
  root = mkdtempSync(join(tmpdir(), "check-pr-size-"));
  git("init", "--quiet", "--initial-branch=main");
  writeFileSync(join(root, "README.md"), "base\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "base");
  git("switch", "--quiet", "-c", "feature");
  const paths = [...Array.from({ length: count }, (_, i) => `src/file-${i}.ts`), ...extra];
  for (const path of paths) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), "x\n");
  }
  git("add", ".");
  git("commit", "--quiet", "-m", "change");
}

function check(approved = "false") {
  if (!root) throw new Error("call branch() first");
  const args = [script, "--base", "main", "--cwd", root, "--approved", approved];
  const result = spawnSync(process.execPath, args, { encoding: "utf8" });
  return { status: result.status, output: result.stdout + result.stderr };
}

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

describe("check-pr-size", () => {
  it("passes at the limit", () => {
    branch(40);
    expect(check()).toMatchObject({ status: 0, output: expect.stringContaining("40 of 40") });
  });

  it("fails one file over the limit", () => {
    branch(41);
    const { status, output } = check();
    expect(status).toBe(1);
    expect(output).toContain("41 files changed, the limit is 40");
  });

  it("does not count the lockfile", () => {
    branch(40, ["pnpm-lock.yaml"]);
    expect(check().status).toBe(0);
  });

  it("counts only the branch's own changes when the base moved on", () => {
    branch(40);
    git("switch", "--quiet", "main");
    for (let i = 0; i < 5; i++) writeFileSync(join(root ?? "", `main-${i}.ts`), "x\n");
    git("add", ".");
    git("commit", "--quiet", "-m", "main moves on");
    git("switch", "--quiet", "feature");
    expect(check()).toMatchObject({ status: 0, output: expect.stringContaining("40 of 40") });
  });

  it("counts a rename once and a deletion once", () => {
    branch(1);
    git("mv", "README.md", "docs.md");
    git("commit", "--quiet", "-m", "rename");
    expect(check().output).toContain("2 of 40");
    git("rm", "--quiet", "docs.md");
    git("commit", "--quiet", "-m", "delete");
    expect(check().output).toContain("2 of 40");
  });

  it("fails clearly when the base is missing", () => {
    branch(1);
    const result = spawnSync(process.execPath, [script, "--base", "nope", "--cwd", root ?? ""], {
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("cannot diff against nope");
  });

  it("passes over the limit when a person approved it", () => {
    branch(41);
    const { status, output } = check("true");
    expect(status).toBe(0);
    expect(output).toContain("approved by label");
  });
});
