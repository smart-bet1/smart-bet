import type { ApiError } from "@smart-bet/contracts";
import type { Logger } from "@smart-bet/core/platform/logger";
import type { ErrorHandler, MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { requestId } from "hono/request-id";

declare module "hono" {
  interface ContextVariableMap {
    /** Request-scoped logger, bound to the request ID. */
    log: Logger;
  }
}

export const REQUEST_ID_HEADER = "x-request-id";

/**
 * Takes the caller's x-request-id when it is short and safe (letters, digits, "_", "-", "="),
 * otherwise generates a UUID; echoes it in the response. A caller's value is accepted so a
 * request can be followed from web through api into jobs.
 */
export const requestIdMiddleware = () =>
  requestId({ headerName: REQUEST_ID_HEADER, limitLength: 128 });

/** Binds a child logger to the request and logs one line when the response is ready. */
export const requestLogger =
  (log: Logger): MiddlewareHandler =>
  async (c, next) => {
    const reqLog = log.child({ requestId: c.get("requestId") });
    c.set("log", reqLog);
    const started = performance.now();
    await next();
    // The path only: a query string can carry tokens or emails.
    reqLog.info(
      {
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs: Math.round(performance.now() - started),
      },
      "request completed",
    );
  };

/** Logs an unexpected error with its stack and answers with the standard error shape. */
export const errorHandler: ErrorHandler = (err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  c.get("log").error({ err, method: c.req.method, path: c.req.path }, "request failed");
  const body: ApiError = { code: "internal_error", message: "Internal server error" };
  return c.json(body, 500);
};
