// Outgoing email behind one interface. The real provider comes with
// https://linear.app/smart-bet/issue/SMA-10; until then development prints mail to the console.

import type { Logger } from "../logger/index.ts";

export type Mail = { to: string; subject: string; text: string };

export type Mailer = { send: (mail: Mail) => Promise<void> };

export class MailNotConfiguredError extends Error {
  override name = "MailNotConfiguredError";
}

type Print = (text: string) => void;

const printToStdout: Print = (text) => {
  process.stdout.write(`${text}\n`);
};

/**
 * Development only: prints the whole message, links and their tokens included, so a developer can
 * follow them. It bypasses the logger on purpose, because redaction would censor the link; it is
 * the one place a token may be printed. Config refuses this transport in production.
 */
export const createLogMailer = (log: Logger, print: Print = printToStdout): Mailer => ({
  send: async ({ to, subject, text }) => {
    log.info({ to, subject }, "mail printed to stdout (MAIL_TRANSPORT=log)");
    print(`----- mail to ${to}: ${subject}\n${text}\n-----`);
  },
});

/** No transport configured: every send fails, so mail is never dropped silently. */
export const unconfiguredMailer: Mailer = {
  send: async () => {
    throw new MailNotConfiguredError("No mail transport is configured (MAIL_TRANSPORT)");
  },
};

export const createMailer = (transport: "log" | "none", log: Logger): Mailer =>
  transport === "log" ? createLogMailer(log) : unconfiguredMailer;
