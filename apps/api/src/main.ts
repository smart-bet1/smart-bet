import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";

// Validated configuration replaces these process.env reads in the config task.
const port = Number(process.env.API_PORT ?? 3001);

const server = serve({ fetch: createApp().fetch, port }, (info) => {
  console.log(`api listening on http://localhost:${info.port}`);
});

const shutdown = () => server.close(() => process.exit(0));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
