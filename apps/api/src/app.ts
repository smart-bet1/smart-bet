import type { Flags } from "@smart-bet/core/platform/flags";
import { Hono } from "hono";

export type AppDeps = { flags: Flags };

export const createApp = ({ flags }: AppDeps) => {
  const app = new Hono();
  app.get("/health", (c) => c.json({ status: "ok" }));
  // Public: these values reach the browser anyway (docs/adr/004-platform-code-and-flag-delivery.md).
  app.get("/flags", async (c) => c.json(await flags.webValues()));
  return app;
};
