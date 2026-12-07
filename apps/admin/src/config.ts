import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import type { ClientIpSource, WebPlatformSettings } from "@smart-bet/web-platform";
import { z } from "zod";

// The only admin code that reads process.env (docs/adr/007-admin-app.md, "Shape"). Server-side
// only: none of these values is sent to the browser. The rules match apps/web/src/config.ts.

type Env = Readonly<Record<string, string | undefined>>;

export type AdminConfig = WebPlatformSettings;

const DEV_API_URL = "http://localhost:3001";

export function parseAdminConfig(env: Env): AdminConfig {
  // Like the API: an unset NODE_ENV means production, so a forgotten variable fails safe.
  // next build and next start set it to production, next dev to development.
  const production = !env.NODE_ENV || env.NODE_ENV === "production";
  const apiUrl = z.url({
    protocol: /^https?$/,
    error: (issue) => (issue.input === undefined ? "required" : "expected an http(s) URL"),
  });
  const schema = z
    .object({
      // Outside production the local API is the obvious default; production must say where it is.
      API_URL: production ? apiUrl : apiUrl.default(DEV_API_URL),
      CLIENT_IP_HEADER: z
        .string()
        .regex(/^[A-Za-z0-9-]+$/, "expected a header name")
        .transform((name) => name.toLowerCase())
        // Clients can send these themselves (this app sets the first, proxies append to the
        // second); use TRUSTED_PROXY_HOPS for X-Forwarded-For.
        .refine(
          (name) => name !== FORWARDED_CLIENT_IP_HEADER && name !== "x-forwarded-for",
          "expected a header only the edge proxy sets, not x-forwarded-for or " +
            FORWARDED_CLIENT_IP_HEADER,
        )
        .optional(),
      TRUSTED_PROXY_HOPS: z
        .string()
        .regex(/^[1-9]\d*$/, "expected a positive integer")
        .transform(Number)
        .optional(),
    })
    .superRefine((values, ctx) => {
      const set = [values.CLIENT_IP_HEADER, values.TRUSTED_PROXY_HOPS].filter(
        (value) => value !== undefined,
      ).length;
      if (set > 1)
        ctx.addIssue({
          code: "custom",
          path: ["TRUSTED_PROXY_HOPS"],
          message: "set either CLIENT_IP_HEADER or TRUSTED_PROXY_HOPS, not both",
        });
      if (set === 0 && production)
        ctx.addIssue({
          code: "custom",
          path: ["CLIENT_IP_HEADER"],
          message: "required in production (or TRUSTED_PROXY_HOPS)",
        });
    });
  const result = schema.safeParse({
    API_URL: env.API_URL || undefined,
    CLIENT_IP_HEADER: env.CLIENT_IP_HEADER || undefined,
    TRUSTED_PROXY_HOPS: env.TRUSTED_PROXY_HOPS || undefined,
  });
  if (!result.success) {
    const lines = result.error.issues.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid configuration:\n${lines.join("\n")}`);
  }
  const { API_URL, CLIENT_IP_HEADER, TRUSTED_PROXY_HOPS } = result.data;
  const clientIp: ClientIpSource =
    CLIENT_IP_HEADER !== undefined
      ? { kind: "header", name: CLIENT_IP_HEADER }
      : TRUSTED_PROXY_HOPS !== undefined
        ? { kind: "forwardedFor", hops: TRUSTED_PROXY_HOPS }
        : { kind: "local" };
  return { apiUrl: API_URL, clientIp };
}

let cached: AdminConfig | undefined;

export const adminConfig = (): AdminConfig => {
  cached ??= parseAdminConfig(process.env);
  return cached;
};
