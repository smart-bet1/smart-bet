import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import { z } from "zod";

// The only web code that reads process.env (docs/adr/004-platform-code-and-flag-delivery.md).
// Server-side only: none of these values is sent to the browser.

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Where the client's IP comes from (rate limits count per IP). Only a trusted edge proxy may set
 * it: either a header it writes (e.g. x-real-ip) or the address it appends to x-forwarded-for,
 * `hops` entries from the right. Outside production with neither set, every request counts as
 * one local client.
 */
export type ClientIpSource =
  | { kind: "header"; name: string }
  | { kind: "forwardedFor"; hops: number }
  | { kind: "local" };

export type WebConfig = {
  apiUrl: string;
  clientIp: ClientIpSource;
  /** True outside production: development-only pages such as /dev/ui render only then. */
  isDevelopment: boolean;
  /** Which build is running (a release tag or commit), attached to feedback. */
  appVersion: string;
};

const DEV_API_URL = "http://localhost:3001";
const UNKNOWN_VERSION = "unknown";

export function parseWebConfig(env: Env): WebConfig {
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
      APP_VERSION: z
        .string()
        .regex(/^[\w.+-]{1,100}$/, "expected up to 100 letters, digits or . + - _")
        .default(UNKNOWN_VERSION),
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
    APP_VERSION: env.APP_VERSION || undefined,
  });
  if (!result.success) {
    const lines = result.error.issues.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid configuration:\n${lines.join("\n")}`);
  }
  const { API_URL, CLIENT_IP_HEADER, TRUSTED_PROXY_HOPS, APP_VERSION } = result.data;
  const clientIp: ClientIpSource =
    CLIENT_IP_HEADER !== undefined
      ? { kind: "header", name: CLIENT_IP_HEADER }
      : TRUSTED_PROXY_HOPS !== undefined
        ? { kind: "forwardedFor", hops: TRUSTED_PROXY_HOPS }
        : { kind: "local" };
  return { apiUrl: API_URL, clientIp, isDevelopment: !production, appVersion: APP_VERSION };
}

let cached: WebConfig | undefined;

export const webConfig = (): WebConfig => {
  cached ??= parseWebConfig(process.env);
  return cached;
};
