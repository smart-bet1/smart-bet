import { createRoute } from "@hono/zod-openapi";
import {
  API_ERROR_CODES,
  type ApiError,
  type ApiErrorCode,
  FEEDBACK_PAGE_DEFAULT,
  type FeedbackReport as FeedbackReportBody,
  feedbackCursor,
  feedbackPageSchema,
  feedbackQuerySchema,
  feedbackReportSchema,
  feedbackRequestSchema,
  feedbackResponseSchema,
  feedbackStatusRequestSchema,
  feedbackStatusResponseSchema,
} from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { createOpenApiRoutes, errorResponse, jsonContent } from "../../../platform/http/index.ts";
import { asMiddleware, type Permission } from "../../access/index.ts";
import { noEntitlement } from "../../entitlements/index.ts";
import {
  type changeFeedbackStatus,
  type FeedbackReport,
  type FeedbackStatusProblem,
  FeedbackStatusRefused,
  type getFeedback,
  type listFeedback,
} from "../application/inbox.ts";
import type { submitFeedback } from "../application/submit-feedback.ts";

const PATH = "/api/feedback";
const ADMIN_PATH = "/api/admin/feedback";

/** Room for the longest text and filter state the schema accepts, in multi-byte characters. */
const MAX_BODY_BYTES = 64 * 1024;

type Tail<F> = F extends (deps: never, ...rest: infer R) => infer T ? (...rest: R) => T : never;

export type FeedbackRoutesDeps = {
  /** Hides the routes while the `accounts` flag is off: only signed-in users send feedback. */
  flagGate: MiddlewareHandler;
  /** Refuses cookie-authenticated writes from another origin than web's, or not as JSON. */
  sameOriginJson: MiddlewareHandler;
  /** The same for /api/admin/*, which only the admin origin may write to. */
  adminSameOriginJson: MiddlewareHandler;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  submit: (input: Parameters<typeof submitFeedback>[1]) => Promise<{ id: string }>;
  list: Tail<typeof listFeedback>;
  get: Tail<typeof getFeedback>;
  changeStatus: Tail<typeof changeFeedbackStatus>;
};

type RequirePermission = FeedbackRoutesDeps["requirePermission"];

const tooLarge: ApiError = {
  code: API_ERROR_CODES.PAYLOAD_TOO_LARGE,
  message: "Request body too large",
};

const feedbackRoute = (requirePermission: RequirePermission) =>
  createRoute({
    method: "post",
    path: PATH,
    summary: "Send feedback from a beta tester",
    // No entitlement: a user whose access has ended may still tell us about it.
    middleware: [requirePermission("feedback.create"), noEntitlement()] as const,
    request: { body: { required: true, content: jsonContent(feedbackRequestSchema) } },
    responses: {
      201: { description: "Feedback stored", content: jsonContent(feedbackResponseSchema) },
      400: errorResponse("Invalid body"),
      401: errorResponse("No session"),
      403: errorResponse("Missing permission, or a write from another origin"),
      404: errorResponse("Accounts are off"),
      413: errorResponse("Body larger than 64 KiB"),
      415: errorResponse("Body is not JSON"),
    },
  });

const listRoute = (requirePermission: RequirePermission) =>
  createRoute({
    method: "get",
    path: ADMIN_PATH,
    summary: "Feedback reports, newest first, filtered by status and category",
    middleware: [requirePermission("feedback.read")] as const,
    request: { query: feedbackQuerySchema },
    responses: {
      200: { description: "One page of reports", content: jsonContent(feedbackPageSchema) },
      400: errorResponse("Invalid cursor, limit or filter"),
      401: errorResponse("No session"),
      403: errorResponse("Not an admin"),
      404: errorResponse("Accounts are off"),
    },
  });

const reportParams = z.object({ id: z.uuid() });

const reportRoute = (requirePermission: RequirePermission) =>
  createRoute({
    method: "get",
    path: `${ADMIN_PATH}/{id}`,
    summary: "One feedback report with its context and a link to the reported page",
    middleware: [requirePermission("feedback.read")] as const,
    request: { params: reportParams },
    responses: {
      200: { description: "The report", content: jsonContent(feedbackReportSchema) },
      400: errorResponse("Invalid ID"),
      401: errorResponse("No session"),
      403: errorResponse("Not an admin"),
      404: errorResponse("No such report (FEEDBACK_NOT_FOUND), or accounts are off"),
    },
  });

const statusRoute = (requirePermission: RequirePermission) =>
  createRoute({
    method: "post",
    path: `${ADMIN_PATH}/{id}/status`,
    summary: "Give a feedback report another status; any status may follow any other",
    middleware: [requirePermission("feedback.manage")] as const,
    request: {
      params: reportParams,
      body: { required: true, content: jsonContent(feedbackStatusRequestSchema) },
    },
    responses: {
      200: { description: "Status changed", content: jsonContent(feedbackStatusResponseSchema) },
      400: errorResponse("Invalid ID or body"),
      401: errorResponse("No session"),
      403: errorResponse("Missing permission, or a write from another origin"),
      404: errorResponse("No such report (FEEDBACK_NOT_FOUND), or accounts are off"),
      409: errorResponse(
        "The report already has this status (FEEDBACK_STATUS_UNCHANGED), or its status is no " +
          "longer `from` (FEEDBACK_STATUS_CONFLICT)",
      ),
      415: errorResponse("Body is not JSON"),
    },
  });

const notFound: ApiError = {
  code: API_ERROR_CODES.FEEDBACK_NOT_FOUND,
  message: "No feedback report has this ID",
};

const statusRefusals: Record<FeedbackStatusProblem, { status: 404 | 409; code: ApiErrorCode }> = {
  notFound: { status: 404, code: notFound.code },
  unchanged: { status: 409, code: API_ERROR_CODES.FEEDBACK_STATUS_UNCHANGED },
  conflict: { status: 409, code: API_ERROR_CODES.FEEDBACK_STATUS_CONFLICT },
};

const reportBody = (report: FeedbackReport): FeedbackReportBody => ({
  id: report.id,
  createdAt: report.createdAt.toISOString(),
  status: report.status,
  category: report.category,
  text: report.text,
  author: { id: report.authorId, email: report.authorEmail },
  context: {
    url: report.url,
    webUrl: report.webUrl,
    filters: report.filters,
    theme: report.theme,
    appVersion: report.appVersion,
    clientTime: report.clientTime.toISOString(),
    truncated: report.truncated,
  },
});

// The value openapi() returns carries the route types for the Hono client (ADR-003, "API
// Conventions").
export const createFeedbackRoutes = ({
  flagGate,
  sameOriginJson,
  adminSameOriginJson,
  requirePermission,
  submit,
  list,
  get,
  changeStatus,
}: FeedbackRoutesDeps) => {
  const app = createOpenApiRoutes();
  app.use(
    PATH,
    asMiddleware(flagGate),
    asMiddleware(sameOriginJson),
    asMiddleware(bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json(tooLarge, 413) })),
  );
  // Admin writes come only from the admin origin (docs/adr/007-admin-app.md, "Sessions"). The
  // access module applies the same to /api/admin/*; repeated on purpose, so these routes are
  // guarded however the app is composed.
  for (const path of [ADMIN_PATH, `${ADMIN_PATH}/*`])
    app.use(path, asMiddleware(flagGate), asMiddleware(adminSameOriginJson));
  return app
    .openapi(feedbackRoute(requirePermission), async (c) => {
      const { id } = await submit({ authorId: c.get("user").id, request: c.req.valid("json") });
      return c.json({ id }, 201);
    })
    .openapi(listRoute(requirePermission), async (c) => {
      const { cursor, limit = FEEDBACK_PAGE_DEFAULT, ...filter } = c.req.valid("query");
      const { reports, more } = await list({ filter, cursor, limit });
      const rows = reports.map(reportBody);
      const last = rows.at(-1);
      return c.json({ reports: rows, nextCursor: more && last ? feedbackCursor(last) : null }, 200);
    })
    .openapi(reportRoute(requirePermission), async (c) => {
      const report = await get(c.req.valid("param").id);
      return report ? c.json(reportBody(report), 200) : c.json(notFound, 404);
    })
    .openapi(statusRoute(requirePermission), async (c) => {
      try {
        const { from, status } = c.req.valid("json");
        const changed = await changeStatus({
          id: c.req.valid("param").id,
          from,
          status,
          actorId: c.get("user").id,
        });
        return c.json(changed, 200);
      } catch (error) {
        if (!(error instanceof FeedbackStatusRefused)) throw error;
        const { status, code } = statusRefusals[error.problem];
        const refused: ApiError = { code, message: error.message };
        return c.json(refused, status);
      }
    });
};
