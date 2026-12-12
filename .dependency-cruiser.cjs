// Import rules from docs/adr/003-architecture-principles.md, sections 1, 2 and 10, as amended by
// docs/adr/004-platform-code-and-flag-delivery.md and docs/adr/007-admin-app.md, and from
// docs/adr/012-date-picker.md.
// scripts/boundaries.test.ts proves every rule fires on a deliberate violation.
const MODULES = "^packages/core/src/modules/([^/]+)/";
const PLATFORM = "^packages/core/src/platform/";
// Test files may also import the test runner; vitest-only-in-tests keeps it out of other code.
const TEST_RUNNER = "node_modules/vitest/";
// playwright-only-in-e2e keeps the end-to-end runner in each frontend's e2e/ and its config.
const E2E_RUNNER = "node_modules/(@playwright/test|playwright|playwright-core)/";
// Prisma 7 generates its client into the repo, not into node_modules.
const DB_LIBS = ["node_modules/(@prisma|prisma|pg|pg-boss)/", "/generated/prisma/"];
// HTTP, auth, mail, database and job-queue libraries; use cases and rules stay free of them.
const FRAMEWORKS =
  "node_modules/(hono|@hono/[^/]+|better-auth|@better-auth/[^/]+|nodemailer|pg-boss|@prisma/[^/]+)/";

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment: "No circular dependencies between files, modules or packages.",
      from: {},
      to: { circular: true },
    },
    {
      name: "apps-not-importing-apps",
      severity: "error",
      comment: "Apps are separate deployables and never import each other.",
      from: { path: "^apps/([^/]+)/" },
      to: { path: "^apps/([^/]+)/", pathNot: "^apps/$1/" },
    },
    {
      name: "packages-not-importing-apps",
      severity: "error",
      from: { path: "^packages/" },
      to: { path: "^apps/" },
    },
    {
      name: "web-not-importing-core",
      severity: "error",
      comment:
        "The frontends and their shared web-platform code reach data only through the API. Type-only " +
        "imports stay allowed for the Hono RPC client types each module exports (ADR-003, API " +
        "Conventions).",
      from: { path: ["^apps/(web|admin)/", "^packages/web-platform/"] },
      to: { path: "^packages/core/", dependencyTypesNot: ["type-only"] },
    },
    {
      name: "frontend-not-importing-db",
      severity: "error",
      comment: "Code that runs in the browser never touches the database.",
      from: { path: ["^apps/(web|admin)/", "^packages/(ui|contracts|web-platform)/"] },
      to: { path: DB_LIBS },
    },
    {
      name: "analytics-is-pure",
      severity: "error",
      comment:
        "packages/analytics holds pure functions: it imports only packages/contracts and " +
        "decimal.js. No I/O, database or framework.",
      from: { path: "^packages/analytics/" },
      to: {
        path: ["^packages/(core|ui)/", "/generated/", "node_modules/"],
        pathNot: ["node_modules/decimal\\.js/", TEST_RUNNER],
      },
    },
    {
      name: "analytics-no-node-builtins",
      severity: "error",
      from: { path: "^packages/analytics/" },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "contracts-only-zod",
      severity: "error",
      comment: "packages/contracts is shared by server and web: Zod schemas and types only.",
      from: { path: "^packages/contracts/" },
      to: {
        path: ["^packages/(core|analytics|ui)/", "/generated/", "node_modules/"],
        pathNot: ["node_modules/zod/", TEST_RUNNER],
      },
    },
    {
      name: "contracts-no-node-builtins",
      severity: "error",
      from: { path: "^packages/contracts/" },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "ui-not-importing-backend",
      severity: "error",
      from: { path: "^packages/ui/" },
      to: { path: "^packages/core/" },
    },
    {
      name: "module-public-surface-only",
      severity: "error",
      comment: "A module uses another module only through its public index.ts.",
      from: { path: MODULES },
      to: {
        path: "^packages/core/src/modules/[^/]+/.+",
        pathNot: ["^packages/core/src/modules/$1/", "^packages/core/src/modules/[^/]+/index\\.ts$"],
      },
    },
    {
      name: "outside-uses-module-public-surface",
      severity: "error",
      from: { pathNot: "^packages/core/src/modules/" },
      to: {
        path: "^packages/core/src/modules/[^/]+/.+",
        pathNot: "^packages/core/src/modules/[^/]+/index\\.ts$",
      },
    },
    {
      name: "platform-not-importing-modules",
      severity: "error",
      comment: "platform/ is infrastructure for every module and depends on none of them.",
      from: { path: PLATFORM },
      to: { path: "^packages/core/src/modules/" },
    },
    {
      name: "platform-public-surface-only",
      severity: "error",
      comment: "A platform concern uses another concern only through its public index.ts.",
      from: { path: `${PLATFORM}([^/]+)/` },
      to: {
        path: `${PLATFORM}[^/]+/.+`,
        pathNot: [`${PLATFORM}$1/`, `${PLATFORM}[^/]+/index\\.ts$`],
      },
    },
    {
      name: "outside-uses-platform-public-surface",
      severity: "error",
      comment: "Code outside platform/ uses a concern only through its public index.ts.",
      from: { pathNot: PLATFORM },
      to: { path: `${PLATFORM}[^/]+/.+`, pathNot: `${PLATFORM}[^/]+/index\\.ts$` },
    },
    {
      name: "domain-is-innermost",
      severity: "error",
      comment:
        "domain/ imports nothing but its own module's domain, analytics, contracts and the value " +
        "libraries below; never platform/ or another module.",
      from: { path: `${MODULES}domain/` },
      to: {
        path: ["^packages/(core|ui)/", "^apps/", "/generated/"],
        pathNot: "^packages/core/src/modules/$1/domain/",
      },
    },
    {
      name: "domain-only-value-libraries",
      severity: "error",
      comment: "domain/ may use pure value libraries only: no I/O, process state or framework.",
      from: { path: `${MODULES}domain/` },
      to: { path: "node_modules/", pathNot: ["node_modules/(decimal\\.js|zod)/", TEST_RUNNER] },
    },
    {
      name: "vitest-only-in-tests",
      severity: "error",
      comment: "The test runner stays out of shipped code.",
      from: { pathNot: ["\\.test\\.tsx?$", "vitest\\.config\\.ts$"] },
      to: { path: TEST_RUNNER },
    },
    {
      name: "playwright-only-in-e2e",
      severity: "error",
      comment: "The end-to-end test runner stays in each frontend's e2e/ and its config.",
      from: { pathNot: ["^apps/(web|admin)/e2e/", "^apps/(web|admin)/playwright\\.config\\.ts$"] },
      to: { path: E2E_RUNNER },
    },
    {
      name: "date-fns-only-through-day-picker",
      severity: "error",
      comment: "date-fns comes in only as react-day-picker's dependency (ADR-012).",
      from: {},
      to: { path: "node_modules/(date-fns|@date-fns/[^/]+)/" },
    },
    {
      name: "day-picker-only-in-ui",
      severity: "error",
      comment: "Apps use the shared date picker components, not react-day-picker (ADR-012).",
      from: { pathNot: "^packages/ui/" },
      to: { path: "node_modules/(react-day-picker|@daypicker/[^/]+)/" },
    },
    {
      name: "domain-no-node-builtins",
      severity: "error",
      from: { path: `${MODULES}domain/` },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "application-not-importing-outer-layers",
      severity: "error",
      from: { path: `${MODULES}application/` },
      to: { path: "^packages/core/src/modules/[^/]+/(infrastructure|http|jobs)/" },
    },
    {
      name: "db-only-in-infrastructure",
      severity: "error",
      comment:
        "Prisma, SQL and pg-boss live in infrastructure/ only (ADR-003, Modules and Boundaries).",
      from: { path: `${MODULES}(application|http|jobs)/` },
      to: { path: DB_LIBS },
    },
    {
      name: "db-and-jobs-platform-only-in-infrastructure",
      severity: "error",
      comment:
        "platform/db hands out the Prisma client and platform/jobs pg-boss, so only " +
        "infrastructure/ and the index.ts that wires it may import them (ADR-003 section 2, " +
        "ADR-004 section 2); a module's jobs/ may also use platform/jobs, see " +
        "jobs-no-platform-db (https://linear.app/smart-bet/issue/SMA-109). domain/ is also " +
        "covered by domain-is-innermost; it is listed so the layers read whole.",
      from: { path: `${MODULES}(application|domain|http)/` },
      to: { path: `${PLATFORM}(db|jobs)/` },
    },
    {
      name: "jobs-no-platform-db",
      severity: "error",
      comment:
        "A module's jobs/ is an inbound adapter like http/: it declares and schedules its job " +
        "with platform/jobs, checks its flag and calls one use case, never the database " +
        "(https://linear.app/smart-bet/issue/SMA-109).",
      from: { path: `${MODULES}jobs/` },
      to: { path: `${PLATFORM}db/` },
    },
    {
      name: "use-cases-free-of-frameworks",
      severity: "error",
      comment:
        "application/ and domain/ never import HTTP, auth, mail, database or job-queue libraries, " +
        "nor platform/http, which wraps Hono; they reach them through the ports infrastructure/ " +
        "implements (ADR-003 section 2). Some targets overlap domain-only-value-libraries and " +
        "db-only-in-infrastructure on purpose.",
      from: { path: `${MODULES}(application|domain)/` },
      to: { path: [FRAMEWORKS, `${PLATFORM}http/`] },
    },
    {
      name: "infrastructure-not-importing-http",
      severity: "error",
      comment: "Inbound adapters (http/, jobs/) call into infrastructure, never the reverse.",
      from: { path: `${MODULES}infrastructure/` },
      to: { path: "^packages/core/src/modules/[^/]+/(http|jobs)/" },
    },
    {
      name: "http-not-importing-infrastructure",
      severity: "error",
      comment: "Route handlers call use cases; they never reach repositories directly.",
      from: { path: `${MODULES}http/` },
      to: { path: "^packages/core/src/modules/[^/]+/infrastructure/" },
    },
    {
      name: "jobs-not-importing-infrastructure",
      severity: "error",
      comment: "Job handlers call use cases; they never reach repositories directly.",
      from: { path: `${MODULES}jobs/` },
      to: { path: "^packages/core/src/modules/[^/]+/infrastructure/" },
    },
    {
      name: "web-features-independent",
      severity: "error",
      comment: "A frontend feature does not import another feature; shared code moves down.",
      from: { path: "^apps/(web|admin)/src/features/([^/]+)/" },
      to: {
        path: "^apps/$1/src/features/([^/]+)/",
        pathNot: "^apps/$1/src/features/$2/",
      },
    },
    {
      name: "not-to-unresolvable",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },
  ],
  options: {
    // Generated code is reached and checked as a target, but its own imports are not followed.
    doNotFollow: { path: ["node_modules", "/generated/"] },
    // Build and Playwright output; the HTML report holds bundled trace-viewer scripts.
    exclude: { path: ["\\.next/", "/playwright-report/", "/test-results/"] },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.base.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      mainFields: ["module", "main", "types"],
    },
  },
};
