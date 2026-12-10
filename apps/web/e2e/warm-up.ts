import type { FullConfig } from "@playwright/test";

// Global setup: `next dev` compiles a route on its first request, which can take longer than a
// test's budget on a CI runner. Requesting the tested pages once moves that wait here (signed out,
// /baza and /account redirect to sign-in, which compiles it too); the web server's readiness URL
// already compiled /dev/ui/rates. The auth route took 9.5 s to compile on its first sign-in in CI.
const PATHS = ["/dev/ui/grid", "/dev/ui/feedback", "/baza", "/account", "/api/auth/get-session"];

export default async function warmUp(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use.baseURL;
  if (baseURL === undefined) throw new Error("playwright.config.ts sets no baseURL");
  for (const path of PATHS) {
    const response = await fetch(new URL(path, baseURL));
    if (!response.ok) throw new Error(`Warm-up of ${path} failed: HTTP ${response.status}`);
  }
}
