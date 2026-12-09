// Proves scripts/check-pr-meta.mjs accepts titles, branches and descriptions that follow AGENTS.md
// "Git Conventions" and rejects each kind of mistake.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const script = join(dirname(fileURLToPath(import.meta.url)), "check-pr-meta.mjs");

const GOOD = {
  title: "feat(admin): users page with invite and resend",
  branch: "feat/sma-75-admin-users-page",
  body: "## Linear\n\nLinear: SMA-75\n\n## Summary\n",
};

function check(overrides: Partial<typeof GOOD>) {
  const values = { ...GOOD, ...overrides };
  const args = Object.entries(values).flatMap(([name, value]) => [`--${name}=${value}`]);
  const result = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  return { status: result.status, output: result.stdout + result.stderr };
}

describe("check-pr-meta", () => {
  it("passes a pull request that follows the conventions", () => {
    expect(check({})).toMatchObject({ status: 0 });
  });

  it.each([
    "fix: stop rate-limiting session reads",
    "chore(ci)!: drop Node 22",
    "infra(dev): build images in CI",
    "refactor(web-platform): extract the API client",
  ])("accepts the title %s", (title) => {
    expect(check({ title }).status).toBe(0);
  });

  it.each([
    "Add users page",
    "feature(admin): users page",
    "feat(Admin): users page",
    "feat(admin) users page",
    "feat(admin): ",
    "feat(admin):users page",
  ])("rejects the title %s", (title) => {
    const { status, output } = check({ title });
    expect(status).toBe(1);
    expect(output).toContain("title");
  });

  it.each(["docs/sma-88-backend-agents-md", "infra/sma-85-pr-checks-in-ci"])(
    "accepts the branch %s",
    (branch) => {
      expect(check({ branch }).status).toBe(0);
    },
  );

  it.each([
    "main",
    "feat/admin-users",
    "feat/SMA-75-admin-users",
    "feature/sma-75-admin-users",
    "mramor/sma-75-admin-users",
    "feat/sma-75",
    "feat/sma-75--users",
    "feat/sma-75-users-",
  ])("rejects the branch %s", (branch) => {
    const { status, output } = check({ branch });
    expect(status).toBe(1);
    expect(output).toContain("branch");
  });

  it.each([
    ["the template placeholder", "## Linear\n\nLinear: SMA-\n"],
    ["a lower-case key", "linear: SMA-75\n"],
    ["a link inside a sentence", "Fixes Linear: SMA-75 for good\n"],
    ["an empty description", ""],
    ["a number with trailing text", "Linear: SMA-75 and SMA-76\n"],
  ])("rejects a description with %s", (_, body) => {
    const { status, output } = check({ body });
    expect(status).toBe(1);
    expect(output).toContain("Linear");
  });

  it("accepts a description written with Windows line endings", () => {
    expect(check({ body: "## Linear\r\n\r\nLinear: SMA-75\r\n" }).status).toBe(0);
  });

  // A PR's author writes these values; they reach the checker as data, never as options or code.
  it("treats option-like and shell-like text in a description as text", () => {
    const body = "--title=x\n$(id) `id`\n- item\nLinear: SMA-75";
    expect(check({ body }).status).toBe(0);
  });

  it("rejects an option-like title instead of reading it as an option", () => {
    const { status, output } = check({ title: "--help" });
    expect(status).toBe(1);
    expect(output).toContain("title");
  });

  it("reports every problem at once", () => {
    const { status, output } = check({ title: "x", branch: "x", body: "x" });
    expect(status).toBe(1);
    expect(output.match(/check:pr-meta: /g)).toHaveLength(3);
  });
});
