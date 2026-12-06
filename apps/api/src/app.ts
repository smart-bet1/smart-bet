import { Hono } from "hono";

export const createApp = () => {
  const app = new Hono();
  app.get("/health", (c) => c.json({ status: "ok" }));
  return app;
};
