import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import { z } from "zod";
import type { ClientIpSource } from "./client-ip.ts";

/**
 * What the package needs from the app that uses it. It never reads process.env: each app passes
 * these from its own validated config (docs/adr/007-admin-app.md, "Shape").
 */
export type WebPlatformSettings = { apiUrl: string; clientIp: ClientIpSource };

/** The variables both frontends take for these settings, as the app read them. */
export type WebPlatformEnv = {
  API_URL?: string | undefined;
  CLIENT_IP_HEADER?: string | undefined;
  TRUSTED_PROXY_HOPS?: string | undefined;
};

export type SettingsResult =
  | { ok: true; settings: WebPlatformSettings }
  /** One line per invalid variable, "NAME: problem", never echoing the value. */
  | { ok: false; issues: string[] };

const DEV_API_URL = "http://localhost:3001";

/**
 * The rules web and admin share for API_URL and the client-IP source. Outside production the
 * local API and one local client are the defaults; production must name both. An empty value
 * counts as unset.
 */
export function parseWebPlatformSettings(
  env: WebPlatformEnv,
  { production }: { production: boolean },
): SettingsResult {
  const apiUrl = z.url({
    protocol: /^https?$/,
    error: (issue) => (issue.input === undefined ? "required" : "expected an http(s) URL"),
  });
  const schema = z
    .object({
      API_URL: production ? apiUrl : apiUrl.default(DEV_API_URL),
      CLIENT_IP_HEADER: z
        .string()
        .regex(/^[A-Za-z0-9-]+$/, "expected a header name")
        .transform((name) => name.toLowerCase())
        // Clients can send these themselves (the frontend sets the first, proxies append to the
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
  if (!result.success)
    return {
      ok: false,
      issues: result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    };
  const { API_URL, CLIENT_IP_HEADER, TRUSTED_PROXY_HOPS } = result.data;
  return {
    ok: true,
    settings: { apiUrl: API_URL, clientIp: clientIpSource(CLIENT_IP_HEADER, TRUSTED_PROXY_HOPS) },
  };
}

function clientIpSource(header: string | undefined, hops: number | undefined): ClientIpSource {
  if (header !== undefined) return { kind: "header", name: header };
  if (hops !== undefined) return { kind: "forwardedFor", hops };
  return { kind: "local" };
}
