import { createRoute } from "@hono/zod-openapi";
import { type DataHealth, dataHealthSchema } from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import { createOpenApiRoutes, errorResponse, jsonContent } from "../../../platform/http/index.ts";
import { asMiddleware, type Permission } from "../../access/index.ts";
import type { DataHealthReport } from "../application/data-health.ts";

const PATH = "/api/admin/data-health";

export type DataHealthRoutesDeps = {
  /** Hides the route while the `accounts` flag is off, like every admin route. */
  flagGate: MiddlewareHandler;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  read: () => Promise<DataHealthReport>;
};

const dataHealthRoute = (requirePermission: DataHealthRoutesDeps["requirePermission"]) =>
  createRoute({
    method: "get",
    path: PATH,
    summary: "Data jobs, table counts and the import log, for the admin data health screen",
    middleware: [requirePermission("data.health")] as const,
    responses: {
      200: { description: "The data health report", content: jsonContent(dataHealthSchema) },
      401: errorResponse("No session"),
      403: errorResponse("Not an admin"),
      404: errorResponse("Accounts are off"),
    },
  });

const iso = (at: Date) => at.toISOString();
const isoOrNull = (at: Date | null) => (at ? at.toISOString() : null);

export const dataHealthBody = (report: DataHealthReport): DataHealth => ({
  asOf: iso(report.asOf),
  todayFrom: iso(report.todayFrom),
  jobs: report.jobs.map((job) => ({
    name: job.name,
    registered: job.registered,
    lastSuccess: job.lastSuccess && { ...job.lastSuccess, at: iso(job.lastSuccess.at) },
    lastFailure: job.lastFailure && { ...job.lastFailure, at: iso(job.lastFailure.at) },
    nextRunAt: isoOrNull(job.nextRunAt),
  })),
  counts: report.counts,
  imports: {
    today: report.imports.today,
    total: report.imports.total,
    latestRefusals: report.imports.latestRefusals.map((refusal) => ({
      captureId: refusal.captureId.toString(),
      at: iso(refusal.at),
      reason: refusal.reason,
      retryable: refusal.retryable,
      issues: refusal.issues ?? null,
    })),
  },
  freshness: {
    ...report.freshness,
    newestImportAt: isoOrNull(report.freshness.newestImportAt),
  },
});

// Read-only: reads carry no Origin, so no same-origin check applies (docs/adr/007-admin-app.md).
export const createDataHealthRoutes = ({
  flagGate,
  requirePermission,
  read,
}: DataHealthRoutesDeps) => {
  const app = createOpenApiRoutes();
  app.use(PATH, asMiddleware(flagGate));
  return app.openapi(dataHealthRoute(requirePermission), async (c) =>
    c.json(dataHealthBody(await read()), 200),
  );
};
