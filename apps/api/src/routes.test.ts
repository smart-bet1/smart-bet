import { isMiddleware, type RoutePolicy, routePolicy } from "@smart-bet/core";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createTestApp } from "./test-access.ts";

// Deny by default (ADR-003, "Users, Access and Billing"): every api route declares, as its first
// handler, a permission or that it is public. An ALL entry must be marked middleware or be such a
// route too, so `app.all()` cannot slip through as "middleware".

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

  it("catches app.all() without a policy", () => {
    const app = new Hono().all("/admin/everything", (c) => c.text("oops"));
    expect(undeclared(app.routes)).toEqual([
      "ALL /admin/everything: first handler declares no policy",
    ]);
  });
});
