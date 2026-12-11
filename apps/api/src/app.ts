import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { API_ERROR_CODES, healthSchema, webFlagsSchema } from "@smart-bet/contracts";
import { asMiddleware, publicRoute } from "@smart-bet/core";
import type { Flags } from "@smart-bet/core/platform/flags";
import {
  createOpenApiRoutes,
  errorResponse,
  jsonContent,
  sameOriginJson,
} from "@smart-bet/core/platform/http";
import type { Logger } from "@smart-bet/core/platform/logger";
import { errorHandler, requestIdMiddleware, requestLogger } from "./request-context.ts";

// OpenAPIHono, not plain Hono: only an OpenAPIHono sub-app brings its routes into the document.
// biome-ignore lint/suspicious/noExplicitAny: any module's routes fit.
type RouteApp = OpenAPIHono<any, any, any>;

type ModuleRoutes = {
  routes: RouteApp;
  /** Middleware-only sub-app for the module's own admin flag gates. */
  adminGates?: RouteApp;
};

// Only the web-visible values: GET /flags is all the app serves from flags itself.
export type AppDeps = {
  flags: Pick<Flags, "webValues">;
  adminOrigin: string;
  log: Logger;
  isReady: () => Promise<boolean>;
  access: ModuleRoutes;
  entitlements: ModuleRoutes;
  feedback: ModuleRoutes;
  matchGrid: ModuleRoutes;
  dataHealth: ModuleRoutes;
  betaOverview: ModuleRoutes;
  filterUsage: ModuleRoutes;
  savedFilters: ModuleRoutes;
};

export const OPENAPI_PATH = "/openapi.json";

const documentInfo = {
  openapi: "3.1.0",
  info: {
    title: "Smart Bet API",
    version: "0.0.0",
    description:
      "Routes outside Better Auth. Better Auth's /api/auth/* routes keep their own contract " +
      "(docs/adr/005-accounts-and-sessions.md).",
  },
};

export const createApp = ({
  flags,
  adminOrigin,
  log,
  isReady,
  access,
  entitlements,
  feedback,
  matchGrid,
  dataHealth,
  betaOverview,
  filterUsage,
  savedFilters,
}: AppDeps) => {
  // Every route is declared with a Zod contract, so the app can describe itself at OPENAPI_PATH.
  const app = createOpenApiRoutes();
  app.use(asMiddleware(requestIdMiddleware()), asMiddleware(requestLogger(log)));
  app.onError(errorHandler(log));

  app.openapi(
    createRoute({
      method: "get",
      path: "/health",
      summary: "Whether the API is up",
      middleware: [publicRoute()] as const,
      responses: { 200: { description: "The API is up", content: jsonContent(healthSchema) } },
    }),
    (c) => c.json({ status: "ok" as const }, 200),
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/ready",
      summary: "Whether the API can reach the database",
      middleware: [publicRoute()] as const,
      responses: {
        200: { description: "The API is ready", content: jsonContent(healthSchema) },
        503: errorResponse("Database unavailable"),
      },
    }),
    async (c) => {
      if (await isReady()) return c.json({ status: "ok" as const }, 200);
      return c.json({ code: API_ERROR_CODES.SERVICE_UNAVAILABLE, message: "API not ready" }, 503);
    },
  );

  // Public: no auth, because the API is reachable only through web and admin, never from the
  // internet (docs/adr/005-accounts-and-sessions.md). Built once, on the first request.
  let document: ReturnType<typeof app.getOpenAPI31Document> | undefined;
  app.openapi(
    createRoute({
      method: "get",
      path: OPENAPI_PATH,
      summary: "This OpenAPI document",
      middleware: [publicRoute()] as const,
      responses: { 200: { description: "OpenAPI 3.1 document of every route above" } },
    }),
    (c) => {
      document ??= app.getOpenAPI31Document(documentInfo);
      return c.json(document, 200);
    },
  );

  // Public: these values reach the browser anyway (docs/adr/004-platform-code-and-flag-delivery.md).
  app.openapi(
    createRoute({
      method: "get",
      path: "/flags",
      summary: "Values of the flags the web app may see",
      middleware: [publicRoute()] as const,
      responses: {
        200: {
          description: "Web-visible flags and their values",
          content: jsonContent(webFlagsSchema),
        },
      },
    }),
    async (c) => c.json(await flags.webValues(), 200),
  );

  const modules = [
    access,
    entitlements,
    feedback,
    matchGrid,
    dataHealth,
    betaOverview,
    filterUsage,
    savedFilters,
  ];
  // A disabled route stays not found even when the request has no Origin. Once enabled, every
  // admin write must pass the same origin check before reaching its permission or validation.
  for (const module of modules) {
    if (module.adminGates) app.route("/", module.adminGates);
  }
  app.use("/api/admin/*", asMiddleware(sameOriginJson(adminOrigin)));
  for (const module of modules) app.route("/", module.routes);
  return app;
};
