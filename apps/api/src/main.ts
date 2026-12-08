import { serve } from "@hono/node-server";
import { flags as flagList } from "@smart-bet/contracts";
import { createAccess, createEntitlements, createFeedback } from "@smart-bet/core";
import { loadAccessConfigOrExit, loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createDb } from "@smart-bet/core/platform/db";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createLogger } from "@smart-bet/core/platform/logger";
import { createMailer } from "@smart-bet/core/platform/mail";
import { createApp } from "./app.ts";

const config = loadConfigOrExit();
const accessConfig = loadAccessConfigOrExit();
const log = createLogger({ service: "api", level: config.logLevel });
const flags = createFlags(flagList, config.flags);
const db = createDb(config.databaseUrl);
const mailer = createMailer(accessConfig.mail.transport, log);
const access = createAccess({ db, config: accessConfig, flags, mailer, log });
const entitlements = createEntitlements({
  db,
  flags,
  webOrigin: accessConfig.webOrigin,
  adminOrigin: accessConfig.adminOrigin,
  requirePermission: access.requirePermission,
  listAccounts: access.listAccounts,
});
const feedback = createFeedback({
  db,
  flags,
  webOrigin: accessConfig.webOrigin,
  adminOrigin: accessConfig.adminOrigin,
  requirePermission: access.requirePermission,
});
const app = createApp({ flags, log, access, entitlements, feedback });

const server = serve({ fetch: app.fetch, port: config.apiPort }, (info) => {
  log.info({ port: info.port }, `api listening on http://localhost:${info.port}`);
});

const shutdown = () =>
  server.close(() => {
    void db.$disconnect().finally(() => process.exit(0));
  });
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
