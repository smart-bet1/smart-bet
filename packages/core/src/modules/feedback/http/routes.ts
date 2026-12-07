import { createRoute } from "@hono/zod-openapi";
import { type ApiError, feedbackRequestSchema, feedbackResponseSchema } from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createOpenApiRoutes, errorResponse, jsonContent } from "../../../platform/http/index.ts";
import { asMiddleware, type Permission } from "../../access/index.ts";
import { noEntitlement } from "../../entitlements/index.ts";
import type { submitFeedback } from "../application/submit-feedback.ts";

const PATH = "/api/feedback";

/** Room for the longest text and filter state the schema accepts, in multi-byte characters. */
const MAX_BODY_BYTES = 64 * 1024;

export type FeedbackRoutesDeps = {
  /** Hides the route while the `accounts` flag is off: only signed-in users send feedback. */
  flagGate: MiddlewareHandler;
  /** Refuses cookie-authenticated writes from another origin or not as JSON. */
  sameOriginJson: MiddlewareHandler;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  submit: (input: Parameters<typeof submitFeedback>[1]) => Promise<{ id: string }>;
};

const tooLarge: ApiError = { code: "PAYLOAD_TOO_LARGE", message: "Request body too large" };

const feedbackRoute = (requirePermission: FeedbackRoutesDeps["requirePermission"]) =>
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

// Write-only: there is deliberately no route that reads feedback back. The team reads it in the
// database until the admin inbox (https://linear.app/smart-bet/issue/SMA-42) adds one.
// The value openapi() returns carries the route types for the Hono client (ADR-003, "API
// Conventions").
export const createFeedbackRoutes = ({
  flagGate,
  sameOriginJson,
  requirePermission,
  submit,
}: FeedbackRoutesDeps) => {
  const app = createOpenApiRoutes();
  app.use(
    PATH,
    asMiddleware(flagGate),
    asMiddleware(sameOriginJson),
    asMiddleware(bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json(tooLarge, 413) })),
  );
  return app.openapi(feedbackRoute(requirePermission), async (c) => {
    const { id } = await submit({ authorId: c.get("user").id, request: c.req.valid("json") });
    return c.json({ id }, 201);
  });
};
