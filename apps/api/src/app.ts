import type { Flags } from "@smart-bet/core/platform/flags";
import type { Logger } from "@smart-bet/core/platform/logger";
import { Hono } from "hono";
import { errorHandler, requestIdMiddleware, requestLogger } from "./request-context.ts";

export type AppDeps = { flags: Flags; log: Logger };

export const createApp = ({ flags, log }: AppDeps) => {
  const app = new Hono();
  app.use(requestIdMiddleware(), requestLogger(log));
  app.onError(errorHandler(log));
  app.get("/health", (c) => c.json({ status: "ok" }));
  // Public: these values reach the browser anyway (docs/adr/004-platform-code-and-flag-delivery.md).
  app.get("/flags", async (c) => c.json(await flags.webValues()));
  return app;
};
