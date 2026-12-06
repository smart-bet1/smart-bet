// Import rules from docs/adr/003-architecture-principles.md, sections 1, 2 and 10.
const MODULES = "^packages/core/src/modules/([^/]+)/";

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
      name: "web-not-importing-backend",
      severity: "error",
      comment: "The web app reaches data only through the API, never through core or the database.",
      from: { path: "^apps/web/" },
      to: {
        path: ["^packages/core/", "^packages/analytics/"],
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "web-not-importing-db-libs",
      severity: "error",
      from: { path: "^apps/web/" },
      to: { path: "node_modules/(@prisma|prisma|pg|pg-boss)/" },
    },
    {
      name: "analytics-is-pure",
      severity: "error",
      comment: "packages/analytics holds pure functions: no I/O, database or framework imports.",
      from: { path: "^packages/analytics/" },
      to: {
        path: [
          "^packages/(core|ui)/",
          "node_modules/(@prisma|prisma|pg|pg-boss|hono|@hono|next|react|react-dom)/",
        ],
      },
    },
    {
      name: "analytics-no-node-io",
      severity: "error",
      from: { path: "^packages/analytics/" },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "contracts-only-shared",
      severity: "error",
      comment: "packages/contracts is shared by server and web, so it imports no other package.",
      from: { path: "^packages/contracts/" },
      to: { path: "^packages/(core|analytics|ui)/" },
    },
    {
      name: "ui-not-importing-backend",
      severity: "error",
      from: { path: "^packages/ui/" },
      to: { path: "^packages/(core|analytics)/" },
    },
    {
      name: "module-public-surface-only",
      severity: "error",
      comment: "A module uses another module only through its public index.ts.",
      from: { path: `${MODULES}` },
      to: {
        path: "^packages/core/src/modules/([^/]+)/.+",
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
      name: "domain-is-innermost",
      severity: "error",
      comment: "domain/ imports nothing but its own module's domain, analytics and contracts.",
      from: { path: `${MODULES}domain/` },
      to: {
        path: "^packages/(core|ui)/",
        pathNot: "^packages/core/src/modules/$1/domain/",
      },
    },
    {
      name: "domain-no-libraries",
      severity: "error",
      from: { path: `${MODULES}domain/` },
      to: { dependencyTypes: ["npm", "npm-dev", "npm-peer", "npm-optional", "core"] },
    },
    {
      name: "application-not-importing-outer-layers",
      severity: "error",
      from: { path: `${MODULES}application/` },
      to: { path: "^packages/core/src/modules/[^/]+/(infrastructure|http)/" },
    },
    {
      name: "infrastructure-not-importing-http",
      severity: "error",
      from: { path: `${MODULES}infrastructure/` },
      to: { path: "^packages/core/src/modules/[^/]+/http/" },
    },
    {
      name: "http-not-importing-infrastructure",
      severity: "error",
      comment: "Route handlers call use cases; they never reach repositories directly.",
      from: { path: `${MODULES}http/` },
      to: { path: "^packages/core/src/modules/[^/]+/infrastructure/" },
    },
    {
      name: "web-features-independent",
      severity: "error",
      comment: "A frontend feature does not import another feature; shared code moves down.",
      from: { path: "^apps/web/src/features/([^/]+)/" },
      to: {
        path: "^apps/web/src/features/([^/]+)/",
        pathNot: "^apps/web/src/features/$1/",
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
    doNotFollow: { path: "node_modules" },
    exclude: { path: ["\\.next/", "/generated/"] },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.base.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      mainFields: ["module", "main", "types"],
    },
  },
};
