import { describe, expect, it } from "vitest";
import type { Db } from "../../../platform/db/index.ts";
import { captureLogs } from "../../../platform/logger/index.ts";
import { createAuth } from "./better-auth.ts";

describe("Better Auth endpoints", () => {
  // apps/api censors the token of /reset-password/:token in logged paths (loggablePath). A new
  // endpoint with a value in its path, after an upgrade, must be checked for secrets the same way.
  it("has only the known endpoints with a value in the path", () => {
    const auth = createAuth({
      // Never touched: building the endpoint table does not query the database.
      db: {} as Db,
      config: {
        secret: "test-secret-that-is-at-least-32-characters",
        sessionTtlSeconds: 3_600,
        passwordMinLength: 8,
        resetTokenTtlSeconds: 3_600,
        inviteTtlSeconds: 3_600,
        rateLimit: {
          signIn: { windowSeconds: 10, max: 3 },
          passwordReset: { windowSeconds: 60, max: 3 },
        },
      },
      webOrigin: "http://localhost:3000",
      adminOrigin: "http://127.0.0.1:3002",
      mailer: { send: async () => {} },
      log: captureLogs("test").log,
      now: () => new Date(0),
      random: { token: () => "token", id: () => "id" },
    });

    const withParams = Object.values(auth.api)
      .map((endpoint) => (endpoint as { path?: string }).path)
      .filter((path): path is string => path !== undefined && /[:*]/.test(path));
    expect([...new Set(withParams)].sort()).toEqual(["/callback/:id", "/reset-password/:token"]);
  });
});
