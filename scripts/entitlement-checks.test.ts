// Only the entitlements module decides whether a user's access has ended (ADR-003, "Users, Access
// and Billing"). The real guard is the route-policy test (apps/api/src/routes.test.ts), which makes
// every data route ask the module. This text scan is a backstop: nothing else compares an
// access-until date or answers ACCESS_EXPIRED. Biome puts spaces around binary operators, so ` < `
// is an operator and `Promise<{` is not.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");

const OWNER = "packages/core/src/modules/entitlements/";
// An invite's date must lie in the future when it is issued: input validation, not an access check.
const ALLOWED = new Set(["packages/core/src/modules/access/domain/invite.ts"]);
const SKIP = new Set(["node_modules", "generated", ".next", "dist"]);

const COMPARES =
  /\baccessUntil\b[^;]*?(?:\s[<>]=?\s|\.getTime\(|\.valueOf\()|\s[<>]=?\s[^;]*\baccessUntil\b/;
const EXPIRED_CODE = /["'`]ACCESS_EXPIRED["'`]|\bAPI_ERROR_CODES\.ACCESS_EXPIRED\b/;

/** Lines that decide access outside the entitlements module, as "line: text". */
const violations = (source: string): string[] =>
  source.split("\n").flatMap((line, i) => {
    const code = line.replace(/\/\/.*$/, "");
    return COMPARES.test(code) || EXPIRED_CODE.test(code) ? [`${i + 1}: ${line.trim()}`] : [];
  });

function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry)) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) yield path;
  }
}

const workspaceSources = () =>
  ["apps", "packages"].flatMap((group) =>
    readdirSync(join(repo, group)).flatMap((name) => {
      const src = join(repo, group, name, "src");
      return statSync(src, { throwIfNoEntry: false })?.isDirectory() ? [...sources(src)] : [];
    }),
  );

describe("access decisions", () => {
  it("are made only in the entitlements module", () => {
    const found = workspaceSources().flatMap((path) => {
      const file = relative(repo, path).replaceAll("\\", "/");
      if (file.startsWith(OWNER) || ALLOWED.has(file)) return [];
      const source = readFileSync(path, "utf8");
      const checked =
        file === "packages/contracts/src/errors.ts"
          ? source.replace(/^ {2}ACCESS_EXPIRED: "ACCESS_EXPIRED",\r?$/m, "")
          : source;
      return violations(checked).map((v) => `${file}:${v}`);
    });
    expect(found).toEqual([]);
  });

  it.each([
    "if (user.accessUntil < now) return c.json(error, 403);",
    "const open = now >= session.user.accessUntil;",
    "const ended = row.accessUntil.getTime() <= Date.now();",
    'return c.json({ code: "ACCESS_EXPIRED", message: "x" }, 403);',
    'return c.json({ code: API_ERROR_CODES.ACCESS_EXPIRED, message: "x" }, 403);',
  ])("flags %s", (line) => {
    expect(violations(line)).toHaveLength(1);
  });

  it.each([
    "inviteUser: (input: { email: string; accessUntil: Date }) => Promise<{ id: string }>;",
    "accessUntil: invite.accessUntil?.toISOString() ?? null,",
    "const body = z.object({ email: z.email(), accessUntil: accessUntilDateSchema });",
    "// access ends when now > accessUntil",
  ])("allows %s", (line) => {
    expect(violations(line)).toEqual([]);
  });
});
