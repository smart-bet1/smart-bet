import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source, so Next compiles them.
  transpilePackages: [
    "@smart-bet/contracts",
    "@smart-bet/ui",
    "@smart-bet/analytics",
    "@smart-bet/web-platform",
  ],
  // `next dev` run by an AI agent (e2e tests included) would write its own apps/admin/AGENTS.md;
  // agent instructions live in the root AGENTS.md.
  agentRules: false,
};

const withNextIntl = createNextIntlPlugin();

export default withNextIntl(nextConfig);
