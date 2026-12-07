#!/usr/bin/env node
// Fails when a branch changes more than MAX_FILES files against its base: large pull requests are
// hard for agents and people to review (AGENTS.md, "Safe Delivery"). The lockfile is not counted.
// A person approves an exception with the label pr-size:approved, which CI passes as --approved.
// Usage: node scripts/check-pr-size.mjs [--base <ref>] [--cwd <repo>] [--approved true|false].
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

const MAX_FILES = 40;
const IGNORED = new Set(["pnpm-lock.yaml"]);

const { values } = parseArgs({
  options: {
    base: { type: "string", default: "origin/main" },
    cwd: { type: "string" },
    approved: { type: "string", default: "false" },
  },
});

// Three dots: only the branch's own changes since it left the base. A rename counts once.
const diff = ["-c", "diff.renameLimit=0", "diff", "--name-only", "--find-renames"];
let output;
try {
  output = execFileSync("git", [...diff, `${values.base}...HEAD`], {
    cwd: values.cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
} catch {
  console.error(`check:pr-size: cannot diff against ${values.base}; fetch it first`);
  process.exit(1);
}
const files = output.split("\n").filter((file) => file && !IGNORED.has(file));
const approved = values.approved === "true";

if (files.length <= MAX_FILES) {
  console.log(`check:pr-size: ${files.length} of ${MAX_FILES} files`);
} else if (approved) {
  console.log(`check:pr-size: ${files.length} files, over ${MAX_FILES}, approved by label`);
} else {
  console.error(
    `check:pr-size: ${files.length} files changed, the limit is ${MAX_FILES} ` +
      "(pnpm-lock.yaml not counted). Split the work into smaller pull requests, " +
      "or ask a person to add the label pr-size:approved.",
  );
  process.exit(1);
}
