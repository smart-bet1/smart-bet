import { promisify } from "node:util";
import { serve } from "@hono/node-server";
import { flags as flagList } from "@smart-bet/contracts";
import * as core from "@smart-bet/core";
import {
  createAccess,
  createDataHealth,
  createEntitlements,
  createFeedback,
  createMatchGrid,
} from "@smart-bet/core";
import { loadAccessConfigOrExit, loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createDb, createProbeDb } from "@smart-bet/core/platform/db";
import { createFlags } from "@smart-bet/core/platform/flags";
import { dataJobsIn } from "@smart-bet/core/platform/jobs";
import { createLogger } from "@smart-bet/core/platform/logger";
import { createMailer } from "@smart-bet/core/platform/mail";
import { gracefulShutdown } from "@smart-bet/core/platform/shutdown";
import { createApp } from "./app.ts";
import { createApiLifecycle } from "./lifecycle.ts";
import { createReadinessProbe } from "./readiness.ts";

const config = loadConfigOrExit();
const accessConfig = loadAccessConfigOrExit();
const log = createLogger({ service: "api", level: config.logLevel });
const flags = createFlags(flagList, config.flags);
const db = createDb(config.databaseUrl);
const mailer = createMailer(accessConfig.mail, log);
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
const matchGrid = createMatchGrid({
  db,
  flags,
  requirePermission: access.requirePermission,
  requireEntitlement: entitlements.requireEntitlement,
  smallSampleThreshold: config.smallSampleThreshold,
});
const dataHealth = createDataHealth({
  db,
  flags,
  requirePermission: access.requirePermission,
  // Every job a module exports with kind "data", so a new one shows without being listed here.
  dataJobs: dataJobsIn(core),
  staleAfterSeconds: config.dataStaleAfterSeconds,
});
const probeDb = createProbeDb(config.databaseUrl);
const isReady = createReadinessProbe(async () => probeDb.$queryRaw`SELECT 1`);
const app = createApp({
  flags,
  log,
  isReady,
  access,
  entitlements,
  feedback,
  matchGrid,
  dataHealth,
});

const lifecycle = createApiLifecycle(
  app.fetch,
  (): Promise<void> => promisify(server.close.bind(server))(),
  async () => {
    await Promise.all([db.$disconnect(), probeDb.$disconnect()]);
  },
);
const server = serve({ fetch: lifecycle.fetch, port: config.apiPort }, (info) => {
  log.info({ port: info.port }, `api listening on http://localhost:${info.port}`);
});

gracefulShutdown({
  close: lifecycle.close,
  onError: (err) => log.fatal({ err }, "api failed to stop cleanly"),
});
