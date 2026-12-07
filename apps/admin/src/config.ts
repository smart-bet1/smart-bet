import { parseWebPlatformSettings, type WebPlatformSettings } from "@smart-bet/web-platform";

// The only admin code that reads process.env (docs/adr/007-admin-app.md, "Shape"). Server-side
// only: none of these values is sent to the browser. The rules are web's, from web-platform.

type Env = Readonly<Record<string, string | undefined>>;

export type AdminConfig = WebPlatformSettings;

export function parseAdminConfig(env: Env): AdminConfig {
  // Like the API: an unset NODE_ENV means production, so a forgotten variable fails safe.
  // next build and next start set it to production, next dev to development.
  const production = !env.NODE_ENV || env.NODE_ENV === "production";
  const result = parseWebPlatformSettings(env, { production });
  if (!result.ok)
    throw new Error(`Invalid configuration:\n${result.issues.map((i) => `  ${i}`).join("\n")}`);
  return result.settings;
}

let cached: AdminConfig | undefined;

export const adminConfig = (): AdminConfig => {
  cached ??= parseAdminConfig(process.env);
  return cached;
};
