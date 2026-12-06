import { z } from "zod";

// The only web code that reads process.env (docs/adr/004-platform-code-and-flag-delivery.md).
// Server-side only: none of these values is sent to the browser.

type Env = Readonly<Record<string, string | undefined>>;

export type WebConfig = {
  apiUrl: string;
  /** True outside production: development-only pages such as /dev/ui render only then. */
  isDevelopment: boolean;
};

const DEV_API_URL = "http://localhost:3001";

export function parseWebConfig(env: Env): WebConfig {
  const production = env.NODE_ENV === "production";
  const apiUrl = z.url({
    protocol: /^https?$/,
    error: (issue) => (issue.input === undefined ? "required" : "expected an http(s) URL"),
  });
  const schema = z.object({
    // Outside production the local API is the obvious default; production must say where it is.
    API_URL: production ? apiUrl : apiUrl.default(DEV_API_URL),
  });
  const result = schema.safeParse({ API_URL: env.API_URL || undefined });
  if (!result.success) {
    const lines = result.error.issues.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid configuration:\n${lines.join("\n")}`);
  }
  return { apiUrl: result.data.API_URL, isDevelopment: !production };
}

let cached: WebConfig | undefined;

export const webConfig = (): WebConfig => {
  cached ??= parseWebConfig(process.env);
  return cached;
};
