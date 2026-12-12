// Proves each dependency-cruiser rule in .dependency-cruiser.cjs fires on a deliberate violation
// and stays quiet on the allowed imports next to it. A typo in a rule's regex fails this test.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const M = "packages/core/src/modules";
const P = "packages/core/src/platform";
const GENERATED = "packages/core/src/generated/prisma/client.ts";

// Stand-ins for npm packages, so the fixture never touches the real node_modules.
const FAKE_PACKAGES = [
  "pg-boss",
  "@prisma/client",
  "hono",
  "@hono/zod-openapi",
  "better-auth",
  "@better-auth/core",
  "nodemailer",
  "decimal.js",
  "zod",
  "vitest",
  "@playwright/test",
  "playwright",
  "playwright-core",
  "date-fns",
  "@date-fns/tz",
  "react-day-picker",
];

// Files that are only import targets.
const TARGETS: Record<string, string> = {
  "apps/api/src/app.ts": "export const app = 1;",
  "apps/web/src/cycle-b.ts": 'import "./cycle-a.ts";',
  "packages/core/src/index.ts": "export const core = 1;",
  "packages/core/src/types.ts": "export type CoreType = number;",
  "packages/analytics/src/index.ts": "export const roi = 1;",
  [GENERATED]: "export const PrismaClient = 1;",
  [`${M}/odds/index.ts`]: "export const odds = 1;",
  [`${M}/odds/domain/rule.ts`]: "export const rule = 1;",
  [`${M}/odds/application/use-case.ts`]: "export const useCase = 1;",
  [`${M}/odds/infrastructure/repo.ts`]: "export const repo = 1;",
  [`${M}/odds/http/routes.ts`]: "export const routes = 1;",
  [`${M}/odds/jobs/job.ts`]: "export const job = 1;",
  [`${P}/config/index.ts`]: 'export * from "./config.ts";',
  [`${P}/config/config.ts`]: "export const config = 1;",
  [`${P}/db/index.ts`]: "export const db = 1;",
  [`${P}/jobs/index.ts`]: "export const jobs = 1;",
  [`${P}/http/index.ts`]: "export const http = 1;",
  [`${P}/mail/index.ts`]: "export const mail = 1;",
};

type Case = { file: string; source: string; rule: string | null };

const CASES: Case[] = [
  { file: "apps/web/src/cycle-a.ts", source: 'import "./cycle-b.ts";', rule: "no-circular" },
  {
    file: "apps/web/src/to-api.ts",
    source: 'import "../../api/src/app.ts";',
    rule: "apps-not-importing-apps",
  },
  {
    file: "packages/ui/src/to-app.ts",
    source: 'import "../../../apps/api/src/app.ts";',
    rule: "packages-not-importing-apps",
  },
  {
    file: "apps/web/src/to-core.ts",
    source: 'import "../../../packages/core/src/index.ts";',
    rule: "web-not-importing-core",
  },
  {
    file: "apps/web/src/core-types.ts",
    source:
      'import type { CoreType } from "../../../packages/core/src/types.ts";\nexport type T = CoreType;',
    rule: null,
  },
  {
    file: "packages/web-platform/src/to-core.ts",
    source: 'import "../../core/src/index.ts";',
    rule: "web-not-importing-core",
  },
  {
    file: "packages/web-platform/src/core-types.ts",
    source: 'import type { CoreType } from "../../core/src/types.ts";\nexport type T = CoreType;',
    rule: null,
  },
  {
    file: "apps/admin/src/to-core.ts",
    source: 'import "../../../packages/core/src/index.ts";',
    rule: "web-not-importing-core",
  },
  {
    file: "apps/admin/src/core-types.ts",
    source:
      'import type { CoreType } from "../../../packages/core/src/types.ts";\nexport type T = CoreType;',
    rule: null,
  },
  {
    file: "apps/admin/src/to-web.ts",
    source: 'import "../../web/src/cycle-b.ts";',
    rule: "apps-not-importing-apps",
  },
  {
    file: "apps/web/src/to-analytics.ts",
    source: 'import "../../../packages/analytics/src/index.ts";',
    rule: null,
  },
  {
    file: "apps/web/src/to-pgboss.ts",
    source: 'import "pg-boss";',
    rule: "frontend-not-importing-db",
  },
  {
    file: "apps/admin/src/to-pgboss.ts",
    source: 'import "pg-boss";',
    rule: "frontend-not-importing-db",
  },
  {
    file: "apps/admin/src/to-generated.ts",
    source: 'import "../../../packages/core/src/generated/prisma/client.ts";',
    rule: "frontend-not-importing-db",
  },
  {
    file: "packages/ui/src/to-generated.ts",
    source: 'import "../../core/src/generated/prisma/client.ts";',
    rule: "frontend-not-importing-db",
  },
  {
    file: "packages/web-platform/src/to-pgboss.ts",
    source: 'import "pg-boss";',
    rule: "frontend-not-importing-db",
  },
  {
    file: "packages/web-platform/src/to-generated.ts",
    source: 'import "../../core/src/generated/prisma/client.ts";',
    rule: "frontend-not-importing-db",
  },
  {
    file: "packages/web-platform/src/to-app.ts",
    source: 'import "../../../apps/api/src/app.ts";',
    rule: "packages-not-importing-apps",
  },
  {
    file: "packages/analytics/src/to-hono.ts",
    source: 'import "hono";',
    rule: "analytics-is-pure",
  },
  {
    file: "packages/analytics/src/to-generated.ts",
    source: 'import "../../core/src/generated/prisma/client.ts";',
    rule: "analytics-is-pure",
  },
  { file: "packages/analytics/src/to-decimal.ts", source: 'import "decimal.js";', rule: null },
  { file: "packages/analytics/src/roi.test.ts", source: 'import "vitest";', rule: null },
  { file: "packages/contracts/src/schema.test.ts", source: 'import "vitest";', rule: null },
  { file: `${M}/odds/domain/rule.test.ts`, source: 'import "vitest";', rule: null },
  {
    file: "packages/analytics/src/to-vitest.ts",
    source: 'import "vitest";',
    rule: "vitest-only-in-tests",
  },
  {
    file: "apps/web/src/to-playwright.ts",
    source: 'import "@playwright/test";',
    rule: "playwright-only-in-e2e",
  },
  {
    file: "apps/web/src/to-playwright-lib.ts",
    source: 'import "playwright";',
    rule: "playwright-only-in-e2e",
  },
  {
    file: "packages/ui/src/to-playwright-core.ts",
    source: 'import "playwright-core";',
    rule: "playwright-only-in-e2e",
  },
  {
    file: "apps/web/src/to-date-fns.ts",
    source: 'import "date-fns";',
    rule: "date-fns-only-through-day-picker",
  },
  {
    file: "packages/ui/src/to-date-fns-tz.ts",
    source: 'import "@date-fns/tz";',
    rule: "date-fns-only-through-day-picker",
  },
  { file: "packages/ui/src/to-day-picker.ts", source: 'import "react-day-picker";', rule: null },
  {
    file: "apps/web/src/to-day-picker.ts",
    source: 'import "react-day-picker";',
    rule: "day-picker-only-in-ui",
  },
  { file: "apps/web/e2e/grid.spec.ts", source: 'import "@playwright/test";', rule: null },
  {
    file: "apps/admin/src/to-playwright.ts",
    source: 'import "@playwright/test";',
    rule: "playwright-only-in-e2e",
  },
  { file: "apps/admin/e2e/sign-in.spec.ts", source: 'import "@playwright/test";', rule: null },
  { file: "apps/admin/playwright.config.ts", source: 'import "@playwright/test";', rule: null },
  { file: "apps/web/playwright.config.ts", source: 'import "@playwright/test";', rule: null },
  {
    file: "packages/analytics/src/to-fs.ts",
    source: 'import "node:fs";',
    rule: "analytics-no-node-builtins",
  },
  {
    file: "packages/contracts/src/to-hono.ts",
    source: 'import "hono";',
    rule: "contracts-only-zod",
  },
  { file: "packages/contracts/src/to-zod.ts", source: 'import "zod";', rule: null },
  {
    file: "packages/contracts/src/to-fs.ts",
    source: 'import "node:fs";',
    rule: "contracts-no-node-builtins",
  },
  {
    file: "packages/ui/src/to-core.ts",
    source: 'import "../../core/src/index.ts";',
    rule: "ui-not-importing-backend",
  },
  {
    file: `${M}/fixtures/application/deep.ts`,
    source: 'import "../../odds/domain/rule.ts";',
    rule: "module-public-surface-only",
  },
  {
    file: `${M}/fixtures/application/public.ts`,
    source: 'import "../../odds/index.ts";',
    rule: null,
  },
  {
    file: "packages/core/src/deep.ts",
    source: 'import "./modules/odds/domain/rule.ts";',
    rule: "outside-uses-module-public-surface",
  },
  {
    file: `${M}/odds/domain/to-infra.ts`,
    source: 'import "../infrastructure/repo.ts";',
    rule: "domain-is-innermost",
  },
  { file: `${M}/odds/domain/to-own.ts`, source: 'import "./rule.ts";', rule: null },
  { file: `${M}/odds/domain/to-decimal.ts`, source: 'import "decimal.js";', rule: null },
  { file: `${M}/odds/domain/to-zod.ts`, source: 'import "zod";', rule: null },
  {
    file: `${M}/odds/domain/to-hono.ts`,
    source: 'import "hono";',
    rule: "domain-only-value-libraries",
  },
  {
    file: `${M}/odds/domain/to-platform.ts`,
    source: 'import "../../../platform/config/index.ts";',
    rule: "domain-is-innermost",
  },
  {
    file: `${P}/flags/to-module.ts`,
    source: 'import "../../modules/odds/index.ts";',
    rule: "platform-not-importing-modules",
  },
  {
    file: `${P}/flags/deep.ts`,
    source: 'import "../config/config.ts";',
    rule: "platform-public-surface-only",
  },
  { file: `${P}/flags/public.ts`, source: 'import "../config/index.ts";', rule: null },
  {
    file: `${M}/odds/application/deep-platform.ts`,
    source: 'import "../../../platform/config/config.ts";',
    rule: "outside-uses-platform-public-surface",
  },
  {
    file: `${M}/odds/application/platform.ts`,
    source: 'import "../../../platform/config/index.ts";',
    rule: null,
  },
  {
    file: `${M}/odds/domain/to-fs.ts`,
    source: 'import "node:fs";',
    rule: "domain-no-node-builtins",
  },
  {
    file: `${M}/odds/application/to-http.ts`,
    source: 'import "../http/routes.ts";',
    rule: "application-not-importing-outer-layers",
  },
  {
    file: `${M}/odds/application/to-prisma.ts`,
    source: 'import "@prisma/client";',
    rule: "db-only-in-infrastructure",
  },
  {
    file: `${M}/odds/http/to-generated.ts`,
    source: 'import "../../../generated/prisma/client.ts";',
    rule: "db-only-in-infrastructure",
  },
  {
    file: `${M}/odds/application/to-platform-db.ts`,
    source: 'import "../../../platform/db/index.ts";',
    rule: "db-and-jobs-platform-only-in-infrastructure",
  },
  {
    file: `${M}/odds/http/to-platform-jobs.ts`,
    source: 'import "../../../platform/jobs/index.ts";',
    rule: "db-and-jobs-platform-only-in-infrastructure",
  },
  {
    file: `${M}/odds/domain/to-platform-db.ts`,
    source: 'import "../../../platform/db/index.ts";',
    rule: "db-and-jobs-platform-only-in-infrastructure",
  },
  {
    file: `${M}/odds/application/to-platform-config.ts`,
    source: 'import "../../../platform/config/index.ts";',
    rule: null,
  },
  {
    file: `${M}/odds/infrastructure/to-platform-db.ts`,
    source: 'import "../../../platform/db/index.ts";',
    rule: null,
  },
  // A module's index.ts wires infrastructure, so it may import platform/db and platform/jobs.
  { file: `${M}/rates/index.ts`, source: 'import "../../platform/jobs/index.ts";', rule: null },
  {
    file: `${M}/odds/application/to-hono.ts`,
    source: 'import "hono";',
    rule: "use-cases-free-of-frameworks",
  },
  {
    file: `${M}/odds/application/to-zod-openapi.ts`,
    source: 'import "@hono/zod-openapi";',
    rule: "use-cases-free-of-frameworks",
  },
  {
    file: `${M}/odds/application/to-better-auth.ts`,
    source: 'import "better-auth";',
    rule: "use-cases-free-of-frameworks",
  },
  {
    file: `${M}/odds/domain/to-nodemailer.ts`,
    source: 'import "nodemailer";',
    rule: "use-cases-free-of-frameworks",
  },
  {
    file: `${M}/odds/application/to-pg-boss.ts`,
    source: 'import "pg-boss";',
    rule: "use-cases-free-of-frameworks",
  },
  {
    file: `${M}/odds/application/to-better-auth-core.ts`,
    source: 'import "@better-auth/core";',
    rule: "use-cases-free-of-frameworks",
  },
  // Use cases send mail through the Mailer port that platform/mail declares.
  {
    file: `${M}/odds/application/to-platform-mail.ts`,
    source: 'import "../../../platform/mail/index.ts";',
    rule: null,
  },
  {
    file: `${M}/odds/application/to-prisma-client.ts`,
    source: 'import "@prisma/client";',
    rule: "use-cases-free-of-frameworks",
  },
  {
    file: `${M}/odds/application/to-platform-http.ts`,
    source: 'import "../../../platform/http/index.ts";',
    rule: "use-cases-free-of-frameworks",
  },
  { file: `${M}/odds/http/to-hono.ts`, source: 'import "hono";', rule: null },
  {
    file: `${M}/odds/http/to-platform-http.ts`,
    source: 'import "../../../platform/http/index.ts";',
    rule: null,
  },
  {
    file: `${M}/odds/infrastructure/to-generated.ts`,
    source: 'import "../../../generated/prisma/client.ts";',
    rule: null,
  },
  {
    file: `${M}/odds/infrastructure/to-http.ts`,
    source: 'import "../http/routes.ts";',
    rule: "infrastructure-not-importing-http",
  },
  {
    file: `${M}/odds/http/to-infra.ts`,
    source: 'import "../infrastructure/repo.ts";',
    rule: "http-not-importing-infrastructure",
  },
  {
    file: `${M}/odds/http/to-use-case.ts`,
    source: 'import "../application/use-case.ts";',
    rule: null,
  },
  {
    file: `${M}/odds/application/to-jobs.ts`,
    source: 'import "../jobs/job.ts";',
    rule: "application-not-importing-outer-layers",
  },
  {
    file: `${M}/odds/infrastructure/to-jobs.ts`,
    source: 'import "../jobs/job.ts";',
    rule: "infrastructure-not-importing-http",
  },
  {
    file: `${M}/odds/jobs/to-infra.ts`,
    source: 'import "../infrastructure/repo.ts";',
    rule: "jobs-not-importing-infrastructure",
  },
  {
    file: `${M}/odds/jobs/to-generated.ts`,
    source: 'import "../../../generated/prisma/client.ts";',
    rule: "db-only-in-infrastructure",
  },
  {
    file: `${M}/odds/jobs/to-pg-boss.ts`,
    source: 'import "pg-boss";',
    rule: "db-only-in-infrastructure",
  },
  {
    file: `${M}/odds/jobs/to-platform-db.ts`,
    source: 'import "../../../platform/db/index.ts";',
    rule: "jobs-no-platform-db",
  },
  {
    file: `${M}/odds/jobs/to-platform-jobs.ts`,
    source: 'import "../../../platform/jobs/index.ts";',
    rule: null,
  },
  {
    file: `${M}/odds/jobs/to-use-case.ts`,
    source: 'import "../application/use-case.ts";\nimport "../domain/rule.ts";',
    rule: null,
  },
  {
    file: "apps/web/src/features/alpha/a.ts",
    source: 'import "../beta/b.ts";',
    rule: "web-features-independent",
  },
  { file: "apps/web/src/features/beta/b.ts", source: "export const b = 1;", rule: null },
  {
    file: "apps/admin/src/features/alpha/a.ts",
    source: 'import "../beta/b.ts";',
    rule: "web-features-independent",
  },
  {
    file: "apps/admin/src/features/beta/b.ts",
    source: 'import "./c.ts";\nexport const b = 1;',
    rule: null,
  },
  { file: "apps/admin/src/features/beta/c.ts", source: "export const c = 1;", rule: null },
  { file: "apps/web/src/missing.ts", source: 'import "./nope.ts";', rule: "not-to-unresolvable" },
];

let root = "";
let violations: { from: string; rule: { name: string } }[] = [];

const write = (path: string, content: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
};

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "boundaries-"));
  copyFileSync(join(repo, "tsconfig.base.json"), join(root, "tsconfig.base.json"));
  for (const name of FAKE_PACKAGES) {
    write(`node_modules/${name}/package.json`, JSON.stringify({ name, main: "index.js" }));
    write(`node_modules/${name}/index.js`, "");
  }
  for (const [path, content] of Object.entries(TARGETS)) write(path, content);
  for (const { file, source } of CASES) write(file, source);

  const result = spawnSync(
    join(repo, "node_modules/.bin/depcruise"),
    [
      "apps",
      "packages",
      "--config",
      join(repo, ".dependency-cruiser.cjs"),
      "--output-type",
      "json",
    ],
    { cwd: root, encoding: "utf8" },
  );
  // depcruise exits 1 when it finds violations, which is the expected outcome here.
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`depcruise failed (${result.status}): ${result.stderr || result.error}`);
  }
  violations = JSON.parse(result.stdout).summary.violations;
}, 60_000);

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("dependency-cruiser boundary rules", () => {
  it.each(CASES.filter((c) => c.rule))("$rule fires for $file", ({ file, rule }) => {
    const fired = violations.filter((v) => v.from === file).map((v) => v.rule.name);
    expect(fired).toContain(rule);
  });

  it.each(CASES.filter((c) => !c.rule))("allows $file", ({ file }) => {
    const fired = violations.filter((v) => v.from === file).map((v) => v.rule.name);
    expect(fired).toEqual([]);
  });
});
