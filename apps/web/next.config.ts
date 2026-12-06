import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source, so Next compiles them.
  transpilePackages: ["@smart-bet/contracts", "@smart-bet/ui"],
};

export default nextConfig;
