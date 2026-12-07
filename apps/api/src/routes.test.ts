import { type RoutePolicy, routePolicy } from "@smart-bet/core";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createTestApp } from "./test-access.ts";

// Deny by default (ADR-003, "Users, Access and Billing"): every route of the api declares a
// permission or that it is public. Middleware registered with `use` (method ALL) is not a route.

type Routes = Hono["routes"];

function policies(routes: Routes) {
  const byRoute = new Map<string, RoutePolicy[]>();
  for (const route of routes) {
    if (route.method === "ALL") continue;
    const key = `${route.method} ${route.path}`;
    const policy = routePolicy(route.handler);
    byRoute.set(key, [...(byRoute.get(key) ?? []), ...(policy ? [policy] : [])]);
  }
  return byRoute;
}

const undeclared = (routes: Routes) =>
  [...policies(routes)].filter(([, list]) => list.length !== 1).map(([key]) => key);

describe("route policies", () => {
  it("every api route declares exactly one permission or public", () => {
    // No query runs, so the database URL is never connected to.
    const { app } = createTestApp({ databaseUrl: "postgres://none@localhost:1/none" });

    expect(policies(app.routes).size).toBeGreaterThan(0);
    expect(undeclared(app.routes)).toEqual([]);
  });

  it("catches a route that declares nothing", () => {
    const app = new Hono().get("/admin/secret", (c) => c.text("oops"));
    expect(undeclared(app.routes)).toEqual(["GET /admin/secret"]);
  });
});
