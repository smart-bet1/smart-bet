import type { ApiError } from "@smart-bet/contracts";
import { CENSOR, type LogContext, type Logger } from "@smart-bet/core/platform/logger";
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

// Better Auth's GET /reset-password/:token carries a live reset token in the path itself; query
// strings are never logged. Matched loosely (any case, an encoded slash, anywhere in the path):
// the line is logged for paths that 404 too.
const TOKEN_IN_PATH = /(\/reset-password(?:\/|%2f)+)[^/]+/gi;

/** The request path as it may be logged: token path segments are censored. */
export const loggablePath = (path: string) => path.replace(TOKEN_IN_PATH, `$1${CENSOR}`);

/** Binds a child logger to the request and logs one line when the response is ready. */
export const requestLogger =
  (log: Logger): MiddlewareHandler =>
  async (c, next) => {
    const context: LogContext = { requestId: c.get("requestId") };
    const reqLog = log.child(context);
    c.set("log", reqLog);
    const started = performance.now();
    await next();
    // The path only: a query string can carry tokens or emails.
    reqLog.info(
      {
        method: c.req.method,
        path: loggablePath(c.req.path),
        status: c.res.status,
        durationMs: Math.round(performance.now() - started),
      },
      "request completed",
    );
  };

const CODES: Readonly<Record<number, string>> = {
  400: "BAD_REQUEST",
  401: "UNAUTHORIZED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  405: "METHOD_NOT_ALLOWED",
  409: "CONFLICT",
  413: "PAYLOAD_TOO_LARGE",
  415: "UNSUPPORTED_MEDIA_TYPE",
  422: "UNPROCESSABLE_ENTITY",
  429: "TOO_MANY_REQUESTS",
  500: "INTERNAL_ERROR",
  502: "BAD_GATEWAY",
  503: "SERVICE_UNAVAILABLE",
  504: "GATEWAY_TIMEOUT",
};

const codeFor = (status: number) =>
  CODES[status] ?? (status >= 500 ? "INTERNAL_ERROR" : `HTTP_${status}`);

/**
 * Answers every error in the one error shape (ADR-003, "API Conventions"). Unexpected errors and
 * 5xx HTTPExceptions are logged with their stack; their message never reaches the client.
 */
export const errorHandler =
  (rootLog: Logger): ErrorHandler =>
  (err, c) => {
    // Unset when the error comes before requestLogger ran.
    const log = (c.get("log") as Logger | undefined) ?? rootLog;
    const context = { err, method: c.req.method, path: loggablePath(c.req.path) };
    if (err instanceof HTTPException) {
      const status = err.status;
      if (status >= 500) log.error(context, "request failed");
      const body: ApiError = {
        code: codeFor(status),
        message: status >= 500 ? "Internal server error" : err.message || "Request failed",
      };
      return c.json(body, status);
    }
    log.error(context, "request failed");
    const body: ApiError = { code: "INTERNAL_ERROR", message: "Internal server error" };
    return c.json(body, 500);
  };
