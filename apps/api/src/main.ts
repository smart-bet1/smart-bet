import { serve } from "@hono/node-server";
import { flags as flagList } from "@smart-bet/contracts";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createApp } from "./app.ts";

const config = loadConfigOrExit();
const app = createApp({ flags: createFlags(flagList, config.flags) });

const server = serve({ fetch: app.fetch, port: config.apiPort }, (info) => {
  console.log(`api listening on http://localhost:${info.port}`);
});

const shutdown = () => server.close(() => process.exit(0));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
