import { type ApiError, feedbackRequestSchema } from "@smart-bet/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { validator } from "hono/validator";
import { z } from "zod";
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

const validBody = validator("json", (value, c) => {
  const parsed = feedbackRequestSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const error: ApiError = {
    code: "BAD_REQUEST",
    message: "Invalid request body",
    details: z.flattenError(parsed.error).fieldErrors,
  };
  return c.json(error, 400);
});

// Write-only: there is deliberately no route that reads feedback back. The team reads it in the
// database until the admin inbox (https://linear.app/smart-bet/issue/SMA-42) adds one.
// Chained, so the typed Hono client can infer the route (ADR-003, "API Conventions").
export const createFeedbackRoutes = ({
  flagGate,
  sameOriginJson,
  requirePermission,
  submit,
}: FeedbackRoutesDeps) =>
  new Hono()
    .use(
      PATH,
      asMiddleware(flagGate),
      asMiddleware(sameOriginJson),
      asMiddleware(bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json(tooLarge, 413) })),
    )
    // No entitlement: a user whose access has ended may still tell us about it.
    .post(PATH, requirePermission("feedback.create"), noEntitlement(), validBody, async (c) => {
      const { id } = await submit({ authorId: c.get("user").id, request: c.req.valid("json") });
      return c.json({ id }, 201);
    });
