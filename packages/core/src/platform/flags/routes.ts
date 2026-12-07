import { createRoute } from "@hono/zod-openapi";
import { webFlagsSchema } from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import { createOpenApiRoutes, jsonContent } from "../http/index.ts";
import type { Flags } from "./flags.ts";

export type WebFlagRoutesDeps = {
  flags: Pick<Flags, "webValues">;
  /** The route's declared policy: public, from the access module, which platform cannot import. */
  policy: MiddlewareHandler;
};

/**
 * GET /flags: the web-visible flags (docs/adr/004-platform-code-and-flag-delivery.md). Declared
 * here, not in apps/api, so web can import its client type; apps/api mounts it.
 */
export const createWebFlagRoutes = ({ flags, policy }: WebFlagRoutesDeps) =>
  createOpenApiRoutes().openapi(
    createRoute({
      method: "get",
      path: "/flags",
      summary: "Values of the flags the web app may see",
      middleware: [policy] as const,
      responses: {
        200: {
          description: "Web-visible flags and their values",
          content: jsonContent(webFlagsSchema),
        },
      },
    }),
    async (c) => c.json(await flags.webValues(), 200),
  );

/** The GET /flags route's type, for the typed Hono client in web: `hc<WebFlagsClient>(apiUrl)`. */
export type WebFlagsClient = ReturnType<typeof createWebFlagRoutes>;
