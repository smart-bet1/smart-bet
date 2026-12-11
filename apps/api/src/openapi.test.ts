import { createRoute } from "@hono/zod-openapi";
import { isMiddleware, publicRoute, routePolicy } from "@smart-bet/core";
import { createOpenApiRoutes } from "@smart-bet/core/platform/http";
import type { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { OPENAPI_PATH } from "./app.ts";
import { createTestApp } from "./test-access.ts";

// ADR-003, "API Conventions": every route has a Zod contract that also produces the OpenAPI
// document. Better Auth's routes keep their own contract (docs/adr/005-accounts-and-sessions.md).
const BETTER_AUTH_PATH = "/api/auth/*";

type Routes = Hono["routes"];
type Operation = {
  responses?: Record<string, unknown>;
  requestBody?: unknown;
  parameters?: { name: string; in: string; required: boolean; schema: unknown }[];
};
type Document = { openapi: string; paths: Record<string, Record<string, Operation>> };

/** "METHOD /path" of every route in the table, OpenAPI style ({id}), middleware left out. */
function routeKeys(routes: Routes): Map<string, unknown[]> {
  const keys = new Map<string, unknown[]>();
  for (const { method, path, handler } of routes) {
    if ((method === "ALL" && isMiddleware(handler)) || path === BETTER_AUTH_PATH) continue;
    const key = `${method} ${path.replace(/:([^/]+)/g, "{$1}")}`;
    keys.set(key, [...(keys.get(key) ?? []), handler]);
  }
  return keys;
}

const documentKeys = (document: Document) =>
  Object.entries(document.paths).flatMap(([path, operations]) =>
    Object.keys(operations).map((method) => `${method.toUpperCase()} ${path}`),
  );

/** Routes the document does not list, and operations it lists that no route serves. */
function mismatches(routes: Routes, document: Document) {
  const served = [...routeKeys(routes).keys()];
  const documented = documentKeys(document);
  return {
    undocumented: served.filter((key) => !documented.includes(key)),
    unserved: documented.filter((key) => !served.includes(key)),
  };
}

const operation = (document: Document, key: string): Operation => {
  const [method = "", path = ""] = key.split(" ");
  const found = document.paths[path]?.[method.toLowerCase()];
  if (!found) throw new Error(`${key} is not documented`);
  return found;
};

const statuses = (document: Document, key: string) =>
  Object.keys(operation(document, key).responses ?? {}).sort();

// No query runs, so the database URL is never connected to.
const { app } = createTestApp({ databaseUrl: "postgres://none@localhost:1/none" });

async function servedDocument(): Promise<Document> {
  const res = await app.request(OPENAPI_PATH);
  expect(res.status).toBe(200);
  return (await res.json()) as Document;
}

describe("OpenAPI document", () => {
  it("is served without a session, as OpenAPI 3.1", async () => {
    expect((await servedDocument()).openapi).toBe("3.1.0");
  });

  it("lists exactly the routes the app serves, apart from Better Auth's", async () => {
    const document = await servedDocument();

    expect(documentKeys(document).length).toBeGreaterThan(0);
    expect(mismatches(app.routes, document)).toEqual({ undocumented: [], unserved: [] });
    expect(Object.keys(document.paths)).not.toContain(BETTER_AUTH_PATH);
  });

  it("catches a route added without a contract", () => {
    const routes = createOpenApiRoutes().openapi(
      createRoute({
        method: "get",
        path: "/items/{id}",
        middleware: [publicRoute()] as const,
        request: { params: z.object({ id: z.string() }) },
        responses: { 200: { description: "An item" } },
      }),
      (c) => c.body(null, 200),
    );
    routes.get("/plain", publicRoute(), (c) => c.text("oops"));
    const document = routes.getOpenAPI31Document({
      openapi: "3.1.0",
      info: { title: "t", version: "1" },
    });

    expect(mismatches(routes.routes, document as unknown as Document)).toEqual({
      undocumented: ["GET /plain"],
      unserved: [],
    });
  });

  it("declares 401 and 403 on every route that needs a permission", async () => {
    const document = await servedDocument();
    const guarded = [...routeKeys(app.routes)]
      .filter(([, handlers]) => routePolicy(handlers[0])?.kind === "permission")
      .map(([key]) => key);

    expect(guarded.length).toBeGreaterThan(0);
    for (const key of guarded)
      expect(statuses(document, key)).toEqual(expect.arrayContaining(["401", "403"]));
  });

  it("declares 400 and 415 on every route that takes a body", async () => {
    const document = await servedDocument();
    const withBody = documentKeys(document).filter((key) => operation(document, key).requestBody);

    expect(withBody.length).toBeGreaterThan(0);
    for (const key of withBody)
      expect(statuses(document, key)).toEqual(expect.arrayContaining(["400", "415"]));
  });

  it("describes GET /flags with the shared webFlagsSchema", async () => {
    const response = operation(await servedDocument(), "GET /flags").responses?.["200"];
    expect(response).toMatchObject({
      content: {
        "application/json": {
          schema: { type: "object", additionalProperties: { type: "boolean" } },
        },
      },
    });
  });

  it.each([
    ["GET /api/admin/users", "users"],
    ["GET /api/admin/audit", "records"],
    ["GET /api/admin/feedback", "reports"],
  ])("preserves the pagination contract of %s", async (key, collection) => {
    const list = operation(await servedDocument(), key);
    const query = (name: string) =>
      list.parameters?.find((parameter) => parameter.in === "query" && parameter.name === name);

    expect(query("cursor")).toMatchObject({
      required: false,
      schema: { type: "string", pattern: expect.any(String) },
    });
    expect(query("limit")).toEqual({
      name: "limit",
      in: "query",
      required: false,
      schema: { type: "integer", minimum: 1, maximum: 100 },
    });
    expect(list.responses?.["200"]).toMatchObject({
      content: {
        "application/json": {
          schema: {
            required: [collection, "nextCursor"],
            properties: {
              [collection]: { type: "array" },
              nextCursor: { type: ["string", "null"] },
            },
          },
        },
      },
    });
  });

  // Middleware answers these, so the typed client learns of them only from the contract.
  it.each([
    ["GET /health", ["200"]],
    ["GET /flags", ["200"]],
    [`GET ${OPENAPI_PATH}`, ["200"]],
    ["GET /api/admin/me", ["200", "401", "403", "404"]],
    ["POST /api/admin/invites", ["201", "400", "401", "403", "404", "409", "415"]],
    ["POST /api/admin/invites/{id}/resend", ["200", "400", "401", "403", "404", "409", "415"]],
    ["GET /api/admin/users", ["200", "400", "401", "403", "404"]],
    ["GET /api/admin/audit", ["200", "400", "401", "403", "404"]],
    ["POST /api/admin/users/{id}/access", ["200", "400", "401", "403", "404", "409", "415"]],
    ["POST /api/admin/users/{id}/block", ["200", "400", "401", "403", "404", "409", "415"]],
    ["POST /api/admin/users/{id}/unblock", ["200", "400", "401", "403", "404", "409", "415"]],
    ["GET /api/me/entitlements", ["200", "401", "403", "404"]],
    ["POST /api/feedback", ["201", "400", "401", "403", "404", "413", "415"]],
    ["POST /api/baza/filter-applied", ["204", "400", "401", "403", "404", "413", "415", "500"]],
    ["GET /api/admin/feedback", ["200", "400", "401", "403", "404"]],
    ["GET /api/admin/feedback/{id}", ["200", "400", "401", "403", "404"]],
    ["POST /api/admin/feedback/{id}/status", ["200", "400", "401", "403", "404", "409", "415"]],
  ])("declares every status %s can answer", async (key, expected) => {
    expect(statuses(await servedDocument(), key)).toEqual(expected);
  });
});
