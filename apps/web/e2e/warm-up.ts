import type { FullConfig } from "@playwright/test";

// Global setup: `next dev` compiles a route on its first request, which can take longer than a
// test's budget on a CI runner. Requesting the grid and feedback pages once moves that wait here; the web
// server's readiness URL already compiled /dev/ui/rates.
const PAGES = ["/dev/ui/grid", "/dev/ui/feedback"];

export default async function warmUp(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use.baseURL;
  if (baseURL === undefined) throw new Error("playwright.config.ts sets no baseURL");
  for (const path of PAGES) {
    const response = await fetch(new URL(path, baseURL));
    if (!response.ok) throw new Error(`Warm-up of ${path} failed: HTTP ${response.status}`);
  }
}
