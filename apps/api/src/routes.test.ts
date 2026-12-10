import { createRoute } from "@hono/zod-openapi";
import {
  isMiddleware,
  needsEntitlement,
  noEntitlement,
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

/** Problems found in the route table, as "METHOD path: problem". */
function undeclared(routes: Routes): string[] {
  const byRoute = new Map<string, unknown[]>();
  for (const { method, path, handler } of routes) {
    if (method === "ALL" && isMiddleware(handler)) continue;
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
