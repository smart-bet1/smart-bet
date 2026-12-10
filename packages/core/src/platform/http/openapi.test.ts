import { createRoute } from "@hono/zod-openapi";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createOpenApiRoutes, errorResponse, jsonContent } from "./openapi.ts";

const route = createRoute({
  method: "post",
  path: "/things/{id}",
  request: {
    params: z.object({ id: z.string().regex(/^\d+$/) }),
    body: { required: true, content: jsonContent(z.object({ name: z.string().min(1) })) },
  },
  responses: {
    201: { description: "Created", content: jsonContent(z.object({ id: z.string() })) },
    400: errorResponse("Invalid request"),
  },
});

const app = createOpenApiRoutes().openapi(route, (c) =>
  c.json({ id: c.req.valid("param").id }, 201),
);

const post = (path: string, body: unknown) =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

describe("createOpenApiRoutes", () => {
  it("passes a valid request to the handler", async () => {
    const res = await post("/things/7", { name: "x" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: "7" });
  });

  it("answers an invalid body with the one error shape and the failing fields", async () => {
    const res = await post("/things/7", { name: "" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      code: "BAD_REQUEST",
      message: "Invalid request body",
      details: { name: [expect.any(String)] },
    });
  });

  it("names the part of the request that failed", async () => {
    const res = await post("/things/x", { name: "x" });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "BAD_REQUEST",
      message: "Invalid request param",
    });
  });

  it("lists the route in its OpenAPI document", () => {
    const doc = app.getOpenAPI31Document({ openapi: "3.1.0", info: { title: "t", version: "1" } });
    expect(Object.keys(doc.paths ?? {})).toEqual(["/things/{id}"]);
    expect(Object.keys(doc.paths?.["/things/{id}"]?.post?.responses ?? {})).toEqual(["201", "400"]);
    expect(doc.paths?.["/things/{id}"]?.post?.responses?.["400"]).toMatchObject({
      content: {
        "application/json": {
          schema: { properties: { code: { enum: expect.arrayContaining(["BAD_REQUEST"]) } } },
        },
      },
    });
  });
});
