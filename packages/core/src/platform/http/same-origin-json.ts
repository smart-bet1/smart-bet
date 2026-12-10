import { API_ERROR_CODES, type ApiError } from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const unsupportedMediaType: ApiError = {
  code: API_ERROR_CODES.UNSUPPORTED_MEDIA_TYPE,
  message: "Send the body as application/json",
};

const crossOrigin: ApiError = {
  code: API_ERROR_CODES.FORBIDDEN,
  message: "Cross-origin request refused",
};

/**
 * For every route that authenticates with the session cookie outside Better Auth: a write must
 * name the one origin its routes belong to (admin's for /api/admin/*, web's for the rest) and
 * carry JSON. A cross-site page can post a form without asking, but a JSON request needs a CORS
 * preflight, which the API never grants. Hono's csrf() is not used: it checks form bodies only.
 */
export const sameOriginJson =
  (allowedOrigin: string): MiddlewareHandler =>
  async (c, next) => {
    if (SAFE_METHODS.has(c.req.method)) return next();
    if (c.req.header("origin") !== allowedOrigin) return c.json(crossOrigin, 403);
    const type = c.req.header("content-type") ?? "";
    if (!/^application\/json\b/i.test(type)) return c.json(unsupportedMediaType, 415);
    return next();
  };
