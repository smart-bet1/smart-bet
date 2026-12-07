import { type ApiError, feedbackRequestSchema } from "@smart-bet/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Permission } from "../../access/index.ts";
import { asMiddleware } from "../../access/index.ts";
import type { submitFeedback } from "../application/submit-feedback.ts";

export const FEEDBACK_PATH = "/api/feedback";

/** Room for the longest text and filter state the schema accepts, in multi-byte characters. */
export const FEEDBACK_MAX_BODY_BYTES = 64 * 1024;

export type FeedbackRoutesDeps = {
  /** Hides the route while the `accounts` flag is off: only signed-in users send feedback. */
  flagGate: MiddlewareHandler;
  /** Refuses cookie-authenticated writes from another origin or not as JSON. */
  sameOriginJson: MiddlewareHandler;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  submit: (input: Parameters<typeof submitFeedback>[1]) => Promise<{ id: string }>;
};

const tooLarge: ApiError = { code: "PAYLOAD_TOO_LARGE", message: "Request body too large" };

// Write-only: there is deliberately no route that reads feedback back. The team reads it in the
// database until the admin inbox (https://linear.app/smart-bet/issue/SMA-42) adds one, behind
// feedback.read.
export function createFeedbackRoutes({
  flagGate,
  sameOriginJson,
  requirePermission,
  submit,
}: FeedbackRoutesDeps) {
  const app = new Hono();
  app.use(
    FEEDBACK_PATH,
    asMiddleware(flagGate),
    asMiddleware(sameOriginJson),
    asMiddleware(
      bodyLimit({ maxSize: FEEDBACK_MAX_BODY_BYTES, onError: (c) => c.json(tooLarge, 413) }),
    ),
  );

  app.post(FEEDBACK_PATH, requirePermission("feedback.create"), async (c) => {
    const parsed = feedbackRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) {
      const error: ApiError = {
        code: "BAD_REQUEST",
        message: "Invalid request body",
        details: z.flattenError(parsed.error).fieldErrors,
      };
      return c.json(error, 400);
    }
    const { id } = await submit({ authorId: c.get("user").id, request: parsed.data });
    return c.json({ id }, 201);
  });

  return app;
}
