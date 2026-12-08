import type { MiddlewareHandler } from "hono";
import type { Db } from "../../platform/db/index.ts";
import { type Flags, requireFlag } from "../../platform/flags/index.ts";
import { sameOriginJson } from "../../platform/http/index.ts";
import type { Permission } from "../access/index.ts";
import { changeFeedbackStatus, getFeedback, listFeedback } from "./application/inbox.ts";
import { submitFeedback } from "./application/submit-feedback.ts";
import { createFeedbackRoutes } from "./http/routes.ts";
import { createPrismaFeedbackStore } from "./infrastructure/prisma-feedback-store.ts";

// Feedback module: beta testers' reports with the context to rebuild their view, and the admin
// inbox that reads them and tracks their status.

export type { FeedbackAuditEntry } from "./application/ports.ts";

export type FeedbackDeps = {
  db: Db;
  flags: Flags;
  /** The only origin allowed to send feedback; reported pages are linked on it too. */
  webOrigin: string;
  /** The only origin allowed to send cookie-authenticated writes to /api/admin/*. */
  adminOrigin: string;
  /** From the access module. */
  requirePermission: (permission: Permission) => MiddlewareHandler;
};

export function createFeedback({
  db,
  flags,
  webOrigin,
  adminOrigin,
  requirePermission,
}: FeedbackDeps) {
  const store = createPrismaFeedbackStore(db);
  const inbox = { store, webOrigin };
  const routes = createFeedbackRoutes({
    flagGate: requireFlag(flags, "accounts"),
    sameOriginJson: sameOriginJson(webOrigin),
    adminSameOriginJson: sameOriginJson(adminOrigin),
    requirePermission,
    submit: (input) => submitFeedback(store, input),
    list: (page) => listFeedback(inbox, page),
    get: (id) => getFeedback(inbox, id),
    changeStatus: (input) => changeFeedbackStatus(inbox, input),
  });
  return { routes };
}

export type Feedback = ReturnType<typeof createFeedback>;

/** The feedback routes' type, for the typed Hono clients: `hc<FeedbackClient>(apiUrl)`. */
export type FeedbackClient = Feedback["routes"];
