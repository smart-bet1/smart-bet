// Proves the Biome plugin biome-plugins/no-bare-openapi-hono.grit flags a bare `new OpenAPIHono()`
// outside platform/http and allows createOpenApiRoutes(). Runs the real biome.json in a temporary
// copy of the repo layout.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const biome = join(repo, "node_modules/.bin/biome");

type Case = { name: string; file: string; code: string; flagged: boolean };

const CASES: Case[] = [
  {
    name: "a module's routes",
    file: "packages/core/src/modules/things/http/routes.ts",
    code: "export const routes = () => new OpenAPIHono();",
    flagged: true,
  },
  {
    name: "the api root, with options",
    file: "apps/api/src/app.ts",
    code: "export const app = new OpenAPIHono({ strict: false });",
    flagged: true,
  },
  {
    name: "a test",
    file: "apps/api/src/routes.test.ts",
    code: "export const app = new OpenAPIHono();",
    flagged: true,
  },
  {
    name: "platform/http, which builds them",
    file: "packages/core/src/platform/http/openapi.ts",
    code: "export const routes = () => new OpenAPIHono({ defaultHook: hook });",
    flagged: false,
  },
  {
    name: "createOpenApiRoutes()",
    file: "packages/core/src/modules/things/http/other.ts",
    code: "export const routes = () => createOpenApiRoutes();",
    flagged: false,
  },
  {
    name: "a plain Hono app",
    file: "apps/api/src/plain.ts",
    code: "export const app = new Hono();",
    flagged: false,
  },
];

let root: string;
let flaggedFiles: Set<string>;

const lint = (...paths: string[]) =>
  spawnSync(
    biome,
    ["lint", "--reporter=json", "--max-diagnostics=none", "--only=plugin", ...paths],
    { cwd: root, encoding: "utf8" },
  );

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "no-bare-openapi-hono-"));
  const config = JSON.parse(readFileSync(join(repo, "biome.json"), "utf8"));
  delete config.$schema;
  config.vcs = { enabled: false };
  writeFileSync(join(root, "biome.json"), JSON.stringify(config));
  cpSync(join(repo, "biome-plugins"), join(root, "biome-plugins"), { recursive: true });

  for (const c of CASES) {
    const file = join(root, c.file);
    mkdirSync(dirname(file), { recursive: true });
    const source = [
      "declare class OpenAPIHono { constructor(init?: object); }",
      "declare class Hono {}",
      "declare const hook: () => void;",
      "declare function createOpenApiRoutes(): OpenAPIHono;",
      c.code,
      "",
    ].join("\n");
    writeFileSync(file, source);
  }

  const report = JSON.parse(lint("apps", "packages").stdout) as {
    diagnostics: { category: string; location: { path: string } }[];
  };
  flaggedFiles = new Set(
    report.diagnostics.filter((d) => d.category === "plugin").map((d) => d.location.path),
  );
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("no-bare-openapi-hono", () => {
  it.each(CASES.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    expect(flaggedFiles.has(c.file)).toBe(c.flagged);
  });

  it("fails the lint run on a violation and passes on clean code", () => {
    expect(lint((CASES.find((c) => c.flagged) as Case).file).status).not.toBe(0);
    expect(lint((CASES.find((c) => !c.flagged) as Case).file).status).toBe(0);
  });
});
