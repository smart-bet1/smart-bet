// Operator command that emails an invite to register as a user: `pnpm --filter @smart-bet/api
// invite --email someone@example.com`. Same path as the admin route, audited with no actor; the
// token is never printed, it only travels in the mail, so a mail transport must be configured.
import { parseArgs } from "node:util";
import { flags as flagList } from "@smart-bet/contracts";
import { createAccess } from "@smart-bet/core";
import { loadAccessConfigOrExit, loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createDb } from "@smart-bet/core/platform/db";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createLogger } from "@smart-bet/core/platform/logger";
import { createMailer } from "@smart-bet/core/platform/mail";

const { values } = parseArgs({ options: { email: { type: "string" } } });
if (!values.email) {
  console.error("Usage: invite --email <address>");
  process.exit(2);
}

const config = loadConfigOrExit();
const accessConfig = loadAccessConfigOrExit();
const log = createLogger({ service: "invite", level: config.logLevel });
const db = createDb(config.databaseUrl);
const access = createAccess({
  db,
  config: accessConfig,
  flags: createFlags(flagList, config.flags),
  mailer: createMailer(accessConfig.mail.transport, log),
  log,
});

try {
  const invite = await access.inviteUser({ email: values.email });
  log.info({ inviteId: invite.id, expiresAt: invite.expiresAt }, "invite sent");
} catch (error) {
  log.error({ err: error }, "invite not sent");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
