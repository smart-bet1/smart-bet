import type { MiddlewareHandler } from "hono";
import type { Db } from "../../platform/db/index.ts";
import { type Flags, requireFlag } from "../../platform/flags/index.ts";
import { sameOriginJson } from "../../platform/http/index.ts";
import type { Permission } from "../access/index.ts";
import { submitFeedback } from "./application/submit-feedback.ts";
import { createFeedbackRoutes } from "./http/routes.ts";
import { createPrismaFeedbackStore } from "./infrastructure/prisma-feedback-store.ts";

// Feedback module: beta testers' reports with the context to rebuild their view. Write-only over
// the API for now; the admin inbox (https://linear.app/smart-bet/issue/SMA-42) will read it.

export type FeedbackDeps = {
  db: Db;
  flags: Flags;
  /** The only origin allowed to send cookie-authenticated writes. */
  webOrigin: string;
  /** From the access module. */
  requirePermission: (permission: Permission) => MiddlewareHandler;
};

export function createFeedback({ db, flags, webOrigin, requirePermission }: FeedbackDeps) {
  const store = createPrismaFeedbackStore(db);
  const routes = createFeedbackRoutes({
    flagGate: requireFlag(flags, "accounts"),
    sameOriginJson: sameOriginJson(webOrigin),
    requirePermission,
    submit: (input) => submitFeedback(store, input),
  });
  return { routes };
}

export type Feedback = ReturnType<typeof createFeedback>;

/** The feedback routes' type, for the typed Hono client in web: `hc<FeedbackClient>(apiUrl)`. */
export type FeedbackClient = Feedback["routes"];
