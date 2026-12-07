// Operator command that creates an admin account: `pnpm --filter @smart-bet/api run create-admin
// --email admin@example.com`, then type the password (or pipe it on stdin). Admins are never
// created over HTTP. Needs only the database; works while the accounts flag is off.
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { flags as flagList } from "@smart-bet/contracts";
import { createAccess } from "@smart-bet/core";
import { loadAccessConfigOrExit, loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createDb } from "@smart-bet/core/platform/db";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createLogger } from "@smart-bet/core/platform/logger";
import { unconfiguredMailer } from "@smart-bet/core/platform/mail";

const { values } = parseArgs({ options: { email: { type: "string" } } });
if (!values.email) {
  console.error("Usage: create-admin --email <address>  (password is read from stdin)");
  process.exit(2);
}

async function readPassword(): Promise<string> {
  const tty = Boolean(process.stdin.isTTY);
  // A non-terminal readline echoes nothing; a terminal one echoes unless muted below.
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: tty });
  if (tty) {
    process.stdout.write("Password: ");
    // readline has no public "hide input" option; replacing its internal _writeToOutput is the
    // usual workaround, so the typed password is never echoed. The prompt was written above.
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = () => {};
  }
  const password = await rl.question("");
  rl.close();
  if (tty) process.stdout.write("\n");
  return password;
}

const config = loadConfigOrExit();
const accessConfig = loadAccessConfigOrExit();
const log = createLogger({ service: "create-admin", level: config.logLevel });
const db = createDb(config.databaseUrl);
const access = createAccess({
  db,
  config: accessConfig,
  flags: createFlags(flagList, config.flags),
  // No email is sent: the admin sets the password here.
  mailer: unconfiguredMailer,
  log,
});

try {
  const admin = await access.createAccount({
    email: values.email,
    password: await readPassword(),
    role: "admin",
  });
  log.info({ userId: admin.id }, "admin account created");
} catch (error) {
  log.error({ err: error }, "admin account not created");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
