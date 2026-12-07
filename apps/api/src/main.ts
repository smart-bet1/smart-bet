import { serve } from "@hono/node-server";
import { flags as flagList } from "@smart-bet/contracts";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createLogger } from "@smart-bet/core/platform/logger";
import { createApp } from "./app.ts";

const config = loadConfigOrExit();
const log = createLogger({ service: "api", level: config.logLevel });
const app = createApp({ flags: createFlags(flagList, config.flags), log });

const server = serve({ fetch: app.fetch, port: config.apiPort }, (info) => {
  log.info({ port: info.port }, `api listening on http://localhost:${info.port}`);
});

const shutdown = () => server.close(() => process.exit(0));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
