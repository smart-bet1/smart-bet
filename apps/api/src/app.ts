import { Hono } from "hono";

export const createApp = () => {
  const app = new Hono();
  app.get("/health", (c) => c.json({ status: "ok" }));
  return app;
};
export const unused = 1 ;var  badly_formatted=2
