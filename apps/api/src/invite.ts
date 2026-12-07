// Operator command that emails an invite to register as a user: `pnpm --filter @smart-bet/api
// run invite --email someone@example.com --access-until 2027-01-31`. The account's access lasts
// through the end of that day in UTC. Same path as the admin route, audited with no actor; the
// token is never printed, it only travels in the mail. Refuses without a mail transport, while the
// accounts flag is off, or with a past date, before anything is written.
import { parseArgs } from "node:util";
import { flags as flagList } from "@smart-bet/contracts";
import { createAccess } from "@smart-bet/core";
import { loadAccessConfigOrExit, loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createDb } from "@smart-bet/core/platform/db";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createLogger } from "@smart-bet/core/platform/logger";
import { createMailer } from "@smart-bet/core/platform/mail";
import { runInviteCommand } from "./invite-command.ts";

const { values } = parseArgs({
  options: { email: { type: "string" }, "access-until": { type: "string" } },
});
const email = values.email;
const accessUntil = values["access-until"];
if (!email || !accessUntil) {
  console.error("Usage: invite --email <address> --access-until <YYYY-MM-DD, last day, UTC>");
  process.exit(2);
}

const config = loadConfigOrExit();
const accessConfig = loadAccessConfigOrExit();
const log = createLogger({ service: "invite", level: config.logLevel });
const flags = createFlags(flagList, config.flags);
const db = createDb(config.databaseUrl);
const access = createAccess({
  db,
  config: accessConfig,
  flags,
  mailer: createMailer(accessConfig.mail.transport, log),
  log,
});

try {
  const result = await runInviteCommand({
    email,
    accessUntil,
    mailTransport: accessConfig.mail.transport,
    accountsOn: await flags.isOn("accounts"),
    inviteUser: access.inviteUser,
  });
  if (result.ok)
    log.info(
      { inviteId: result.inviteId, expiresAt: result.expiresAt, accessUntil: result.accessUntil },
      "invite sent",
    );
  else {
    log.error(result.reason);
    process.exitCode = 1;
  }
} catch (error) {
  log.error({ err: error }, "invite not sent");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
