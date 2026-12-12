import { createRoute } from "@hono/zod-openapi";
import {
  asMiddleware,
  isMiddleware,
  needsEntitlement,
  noEntitlement,
  publicRoute,
  type RoutePolicy,
  routeEntitlement,
  routePolicy,
} from "@smart-bet/core";
import { createOpenApiRoutes } from "@smart-bet/core/platform/http";
import { Hono, type MiddlewareHandler } from "hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createTestApp } from "./test-access.ts";

// Deny by default (ADR-003, "Users, Access and Billing"): every api route declares, as its first
// handler, a permission or that it is public. An ALL entry must be marked middleware or be such a
// route too, so `app.all()` cannot slip through as "middleware". A route that a user whose access
// can end may call declares, as its second handler, the feature it serves (requireEntitlement) or
// that it serves none (noEntitlement), so no data route can skip the entitlements module.

type Routes = Hono["routes"];

const isUse = ({ method, handler }: Routes[number]) => method === "ALL" && isMiddleware(handler);

/** Problems found in the route table, as "METHOD path: problem". */
function undeclared(routes: Routes): string[] {
  const byRoute = new Map<string, unknown[]>();
  for (const route of routes) {
    if (isUse(route)) continue;
    const { method, path, handler } = route;
    const key = `${method} ${path}`;
    byRoute.set(key, [...(byRoute.get(key) ?? []), handler]);
  }
  return [...byRoute].flatMap(([key, handlers]) => {
    const policies = handlers.map(routePolicy);
    if (!policies[0]) return [`${key}: first handler declares no policy`];
    if (policies.slice(1).some(Boolean)) return [`${key}: more than one policy`];
    const entitlements = handlers.map(routeEntitlement);
    if (needsEntitlement(policies[0]) && !entitlements[1])
      return [`${key}: second handler declares no entitlement`];
    if (entitlements.some((entitlement, i) => entitlement && i !== 1))
      return [`${key}: entitlement declared out of place`];
    return [];
  });
}

const policyOf = (routes: Routes) =>
  routes.map((route) => routePolicy(route.handler)).filter((p): p is RoutePolicy => !!p);

type ModuleRoutes = {
  routes: { routes: Routes };
  adminGates?: { routes: Routes };
};

// These legacy namespaces are intentionally scoped to their owning modules; admin gates
// instead name each owned route and leave the shared prefix to the composition root.
const legacyScopes: Readonly<Record<string, readonly string[]>> = {
  access: ["/api/auth/*"],
  entitlements: ["/api/me/*"],
  savedFilters: ["/api/saved-filters/*"],
};

function moduleMiddlewareProblems(
  { routes: { routes }, adminGates }: ModuleRoutes,
  allowedScopes: readonly string[] = [],
): string[] {
  const ownedPaths = new Set(routes.filter((route) => !isUse(route)).map(({ path }) => path));
  const supportedScopes = allowedScopes.filter((scope) =>
    [...ownedPaths].some((path) => path.startsWith(scope.slice(0, -1))),
  );
  const outside = (table: Routes, scopes: readonly string[] = []) => [
    ...new Set(
      table
        .filter(isUse)
        .map(({ path }) => path)
        .filter((path) => (path.includes("*") ? !scopes.includes(path) : !ownedPaths.has(path))),
    ),
  ];
  const gates = adminGates?.routes ?? [];
  // This sub-app is mounted before the origin guard and must not contain endpoints.
  const misplaced = new Set(
    gates.filter((route) => !isUse(route)).map(({ method, path }) => `${method} ${path}`),
  );
  return [
    ...outside(routes, supportedScopes).map((path) => `routes: ${path}`),
    ...outside(gates).map((path) => `adminGates: ${path}`),
    ...[...misplaced].map((route) => `adminGates: ${route} is not middleware`),
  ];
}

describe("module middleware scope", () => {
  it("registers middleware only on the paths owned by each API module", () => {
    const { modules } = createTestApp({ databaseUrl: "postgres://none@localhost:1/none" });

    for (const [name, module] of Object.entries(modules)) {
      expect(moduleMiddlewareProblems(module, legacyScopes[name]), name).toEqual([]);
    }
  });

  const gate = () => asMiddleware((_c, next) => next());
  const itemPath = "/api/admin/feedback/:id";

  it("accepts an owned route pattern in both the module routes and its separate gates", () => {
    const routes = new Hono().use(itemPath, gate()).get(itemPath, (c) => c.text("ok"));
    const adminGates = new Hono().use(itemPath, gate());
    expect(moduleMiddlewareProblems({ routes, adminGates })).toEqual([]);
  });

  it("rejects an endpoint with a declared policy in the middleware-only admin gates", () => {
    const routes = new Hono().get(itemPath, (c) => c.text("ok"));
    const adminGates = new Hono().post(itemPath, publicRoute(), (c) => c.text("ok"));
    expect(moduleMiddlewareProblems({ routes, adminGates })).toEqual([
      `adminGates: POST ${itemPath} is not middleware`,
    ]);
  });

  it.each([
    ["/api/auth/*", "/api/auth/*"],
    ["/api/me/*", "/api/me/entitlements"],
    ["/api/saved-filters/*", "/api/saved-filters/:id"],
  ])("accepts legacy scope %s with an owned route %s", (scope, path) => {
    const routes = new Hono().use(scope, gate()).get(path, (c) => c.text("ok"));
    expect(moduleMiddlewareProblems({ routes }, [scope])).toEqual([]);
  });

  it("does not treat an actual ALL route as use()", () => {
    const routes = new Hono().all("/api/auth/*", publicRoute(), (c) => c.text("ok"));
    expect(moduleMiddlewareProblems({ routes })).toEqual([]);
  });

  it.each(["/api/admin/users", "/api/admin/*", "/*", "/api/other/*"])(
    "rejects out-of-scope middleware on %s in either app",
    (path) => {
      const routes = new Hono().use(path, gate()).get(itemPath, (c) => c.text("ok"));
      const adminGates = new Hono().use(path, gate());
      expect(moduleMiddlewareProblems({ routes, adminGates })).toEqual([
        `routes: ${path}`,
        `adminGates: ${path}`,
      ]);
    },
  );

  it("does not let middleware establish ownership of a legacy scope", () => {
    const scope = "/api/me/*";
    const routes = new Hono().use(scope, gate()).get(itemPath, (c) => c.text("ok"));
    expect(moduleMiddlewareProblems({ routes }, [scope])).toEqual([`routes: ${scope}`]);
  });
});

describe("route policies", () => {
  it("every api route declares exactly one permission or public, first", () => {
    // No query runs, so the database URL is never connected to.
    const { app } = createTestApp({ databaseUrl: "postgres://none@localhost:1/none" });

    expect(policyOf(app.routes).length).toBeGreaterThan(0);
    expect(undeclared(app.routes)).toEqual([]);
  });

  it.each([
    ["GET", "/api/admin/users", "users.read"],
    ["POST", "/api/admin/invites/:id/resend", "users.invite"],
    ["POST", "/api/admin/users/:id/access", "users.manageAccess"],
    ["POST", "/api/admin/users/:id/block", "users.block"],
    ["POST", "/api/admin/users/:id/unblock", "users.block"],
    ["GET", "/api/admin/audit", "audit.read"],
    ["GET", "/api/admin/feedback", "feedback.read"],
    ["GET", "/api/admin/feedback/:id", "feedback.read"],
    ["POST", "/api/admin/feedback/:id/status", "feedback.manage"],
    ["GET", "/api/admin/data-health", "data.health"],
    ["GET", "/api/admin/beta-overview", "admin.access"],
    ["GET", "/api/matches", "data.read"],
    ["GET", "/api/matches/summary", "data.read"],
    ["POST", "/api/saved-filters", "data.read"],
    ["GET", "/api/saved-filters", "data.read"],
    ["PATCH", "/api/saved-filters/:id", "data.read"],
    ["DELETE", "/api/saved-filters/:id", "data.read"],
  ])("%s %s needs %s", (method, path, permission) => {
    const { app } = createTestApp({ databaseUrl: "postgres://none@localhost:1/none" });
    const route = app.routes.find(
      (r) => r.method === method && r.path === path && routePolicy(r.handler),
    );
    expect(route && routePolicy(route.handler)).toEqual({ kind: "permission", permission });
  });

  it("catches a route that declares nothing", () => {
    const app = new Hono().get("/admin/secret", (c) => c.text("oops"));
    expect(undeclared(app.routes)).toEqual(["GET /admin/secret: first handler declares no policy"]);
  });

  it("catches a policy registered after the handler", () => {
    const { access } = createTestApp({ databaseUrl: "postgres://none@localhost:1/none" });
    const app = new Hono().post(
      "/admin/x",
      (_c, next) => next(),
      access.requirePermission("users.invite"),
    );
    expect(undeclared(app.routes)).toEqual(["POST /admin/x: first handler declares no policy"]);
  });

  it("catches a route a user may call that declares no entitlement", () => {
    const { access } = createTestApp({ databaseUrl: "postgres://none@localhost:1/none" });
    const app = new Hono().get("/data", access.requirePermission("account.read"), (c) =>
      c.text("rows"),
    );
    expect(undeclared(app.routes)).toEqual(["GET /data: second handler declares no entitlement"]);
  });

  it("catches an entitlement declared, but not as the second handler", () => {
    const { access, entitlements } = createTestApp({
      databaseUrl: "postgres://none@localhost:1/none",
    });
    const app = new Hono().get(
      "/data",
      access.requirePermission("account.read"),
      (_c, next) => next(),
      entitlements.requireEntitlement("data"),
      (c) => c.text("rows"),
    );
    expect(undeclared(app.routes)).toEqual(["GET /data: second handler declares no entitlement"]);
  });

  it("catches an entitlement declared out of place on an admin-only route", () => {
    const { access } = createTestApp({ databaseUrl: "postgres://none@localhost:1/none" });
    const app = new Hono().post(
      "/admin/x",
      access.requirePermission("users.invite"),
      (_c, next) => next(),
      noEntitlement(),
      (c) => c.text("ok"),
    );
    expect(undeclared(app.routes)).toEqual(["POST /admin/x: entitlement declared out of place"]);
  });

  it("accepts a data route that asks the entitlements module, and an admin-only route", () => {
    const { access, entitlements } = createTestApp({
      databaseUrl: "postgres://none@localhost:1/none",
    });
    const app = new Hono()
      .get(
        "/data",
        access.requirePermission("account.read"),
        entitlements.requireEntitlement("data"),
        (c) => c.text("rows"),
      )
      .post("/admin/x", access.requirePermission("users.invite"), (c) => c.text("ok"));
    expect(undeclared(app.routes)).toEqual([]);
  });

  describe("routes declared with @hono/zod-openapi", () => {
    // openapi() registers the route's `middleware` first, then its validators, then the handler.
    const declared = (middleware: MiddlewareHandler[]) =>
      createOpenApiRoutes().openapi(
        createRoute({
          method: "post",
          path: "/data",
          middleware,
          request: {
            body: { required: true, content: { "application/json": { schema: z.object({}) } } },
          },
          responses: { 200: { description: "Rows" } },
        }),
        (c) => c.body(null, 200),
      );

    it("reads the policy and entitlement from the route's middleware", () => {
      const { access, entitlements } = createTestApp({
        databaseUrl: "postgres://none@localhost:1/none",
      });
      const app = declared([
        access.requirePermission("account.read"),
        entitlements.requireEntitlement("data"),
      ]);
      expect(undeclared(app.routes)).toEqual([]);
    });

    it("catches a route whose middleware declares no policy", () => {
      expect(undeclared(declared([]).routes)).toEqual([
        "POST /data: first handler declares no policy",
      ]);
    });

    it("catches a route a user may call whose middleware declares no entitlement", () => {
      const { access } = createTestApp({ databaseUrl: "postgres://none@localhost:1/none" });
      expect(undeclared(declared([access.requirePermission("account.read")]).routes)).toEqual([
        "POST /data: second handler declares no entitlement",
      ]);
    });
  });

  it("catches app.all() without a policy", () => {
    const app = new Hono().all("/admin/everything", (c) => c.text("oops"));
    expect(undeclared(app.routes)).toEqual([
      "ALL /admin/everything: first handler declares no policy",
    ]);
  });
});
