import { fileURLToPath } from "node:url";
import { securityHeaders } from "@smart-bet/web-platform";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const nextConfig: NextConfig = {
  // A self-contained server for the container image; tracing from the repo root takes the
  // workspace packages it imports along.
  output: "standalone",
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  // Workspace packages ship TypeScript source, so Next compiles them.
  transpilePackages: [
    "@smart-bet/contracts",
    "@smart-bet/ui",
    "@smart-bet/analytics",
    "@smart-bet/web-platform",
  ],
  // `next dev` run by an AI agent (e2e tests included) would write its own apps/web/AGENTS.md
  // over the repo's.
  agentRules: false,
  // The invite and reset pages carry their token in the URL, so they send no Referer.
  headers: async () => securityHeaders(["/invite", "/reset-password"]),
};

const withNextIntl = createNextIntlPlugin();

export default withNextIntl(nextConfig);
