import {
  type Access,
  asMiddleware,
  type Entitlements,
  type Feedback,
  publicRoute,
} from "@smart-bet/core";
import type { Flags } from "@smart-bet/core/platform/flags";
import type { Logger } from "@smart-bet/core/platform/logger";
import { Hono } from "hono";
import { errorHandler, requestIdMiddleware, requestLogger } from "./request-context.ts";

// Only the web-visible values: GET /flags is all the app serves from flags itself.
export type AppDeps = {
  flags: Pick<Flags, "webValues">;
  log: Logger;
  access: Pick<Access, "routes">;
  entitlements: Pick<Entitlements, "routes">;
  feedback: Pick<Feedback, "routes">;
};

export const createApp = ({ flags, log, access, entitlements, feedback }: AppDeps) => {
  const app = new Hono();
  app.use(asMiddleware(requestIdMiddleware()), asMiddleware(requestLogger(log)));
  app.onError(errorHandler(log));
  app.get("/health", publicRoute(), (c) => c.json({ status: "ok" }));
  // Public: these values reach the browser anyway (docs/adr/004-platform-code-and-flag-delivery.md).
  app.get("/flags", publicRoute(), async (c) => c.json(await flags.webValues()));
  app.route("/", access.routes);
  app.route("/", entitlements.routes);
  app.route("/", feedback.routes);
  return app;
};
