import { type Hook, OpenAPIHono } from "@hono/zod-openapi";
import { API_ERROR_CODES, type ApiError, apiErrorSchema } from "@smart-bet/contracts";
import type { Env } from "hono";
import { type ZodType, z } from "zod";

// Every API route is declared with @hono/zod-openapi: its Zod schemas validate the request, type
// the Hono client and produce the OpenAPI document (ADR-003, "API Conventions").

/**
 * Answers a request that fails its route's schema with the one error shape. Without a hook,
 * @hono/zod-openapi answers 400 with the raw ZodError.
 */
const invalidRequest: Hook<unknown, Env, string, Response | undefined> = (result, c) => {
  if (result.success) return undefined;
  const error: ApiError = {
    code: API_ERROR_CODES.BAD_REQUEST,
    message: result.target === "json" ? "Invalid request body" : `Invalid request ${result.target}`,
    details: z.flattenError(result.error).fieldErrors,
  };
  return c.json(error, 400);
};

/** A sub-app whose routes are declared with `openapi(createRoute(...), handler)`. */
export const createOpenApiRoutes = () => new OpenAPIHono({ defaultHook: invalidRequest });

/** A JSON body or response with this schema. */
export const jsonContent = <S extends ZodType>(schema: S) => ({
  "application/json": { schema },
});

/** A response in the one error shape, e.g. from a middleware that refuses the request. */
export const errorResponse = (description: string) => ({
  description,
  content: jsonContent(apiErrorSchema),
});
