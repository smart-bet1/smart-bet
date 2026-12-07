// Operator command that extends or ends a user's access: `pnpm --filter @smart-bet/api run access
// --email someone@example.com --until 2027-03-31` (access through the end of that day in UTC) or
// `--end` (access ends now). Writes an audit record with no actor in the same transaction. Refuses
// for an admin, whose access never ends. Needs only the database; works while the accounts flag is
// off.
import { parseArgs } from "node:util";
import { flags as flagList } from "@smart-bet/contracts";
import { createAccess, createEntitlements } from "@smart-bet/core";
import { loadAccessConfigOrExit, loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createDb } from "@smart-bet/core/platform/db";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createLogger } from "@smart-bet/core/platform/logger";
import { unconfiguredMailer } from "@smart-bet/core/platform/mail";
import { runAccessCommand } from "./access-command.ts";

const { values } = parseArgs({
  options: { email: { type: "string" }, until: { type: "string" }, end: { type: "boolean" } },
});

const config = loadConfigOrExit();
const accessConfig = loadAccessConfigOrExit();
const log = createLogger({ service: "access", level: config.logLevel });
const flags = createFlags(flagList, config.flags);
const db = createDb(config.databaseUrl);
// Entitlements needs access only for its routes' wiring; no mail is sent here.
const access = createAccess({ db, config: accessConfig, flags, mailer: unconfiguredMailer, log });
const entitlements = createEntitlements({
  db,
  flags,
  requirePermission: access.requirePermission,
  listAccounts: access.listAccounts,
  webOrigin: accessConfig.webOrigin,
  adminOrigin: accessConfig.adminOrigin,
});

try {
  const result = await runAccessCommand({ ...values, changeAccess: entitlements.changeAccess });
  if (result.ok)
    log.info({ userId: result.userId, accessUntil: result.accessUntil }, "access changed");
  else if (result.usage) {
    console.error(result.reason);
    process.exitCode = 2;
  } else {
    log.error(result.reason);
    process.exitCode = 1;
  }
} catch (error) {
  log.error({ err: error }, "access not changed");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
