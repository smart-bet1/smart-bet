import { type ClientIpSource, parseWebPlatformSettings } from "@smart-bet/web-platform";
import { z } from "zod";

// The only web code that reads process.env (docs/adr/004-platform-code-and-flag-delivery.md).
// Server-side only: none of these values is sent to the browser.

type Env = Readonly<Record<string, string | undefined>>;

export type WebConfig = {
  apiUrl: string;
  clientIp: ClientIpSource;
  /** True outside production: development-only pages such as /dev/ui render only then. */
  isDevelopment: boolean;
  /** Which build is running (a release tag or commit), attached to feedback. */
  appVersion: string;
};

const UNKNOWN_VERSION = "unknown";

export function parseWebConfig(env: Env): WebConfig {
  // Like the API: an unset NODE_ENV means production, so a forgotten variable fails safe.
  // next build and next start set it to production, next dev to development.
  const production = !env.NODE_ENV || env.NODE_ENV === "production";
  const platform = parseWebPlatformSettings(env, { production });
  const appVersion = z
    .string()
    .regex(/^[\w.+-]{1,100}$/, "expected up to 100 letters, digits or . + - _")
    .default(UNKNOWN_VERSION)
    .safeParse(env.APP_VERSION || undefined);
  const issues = [
    ...(platform.ok ? [] : platform.issues),
    ...(appVersion.success ? [] : appVersion.error.issues.map((i) => `APP_VERSION: ${i.message}`)),
  ];
  if (!platform.ok || !appVersion.success)
    throw new Error(`Invalid configuration:\n${issues.map((i) => `  ${i}`).join("\n")}`);
  return { ...platform.settings, isDevelopment: !production, appVersion: appVersion.data };
}

let cached: WebConfig | undefined;

export const webConfig = (): WebConfig => {
  cached ??= parseWebConfig(process.env);
  return cached;
};
