// Outgoing email behind one interface: SMTP to the provider (docs/adr/009-email-provider.md), or
// in development a transport that prints mail to the console.

import nodemailer from "nodemailer";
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

export type SmtpSettings = {
  host: string;
  port: number;
  user: string;
  password: string;
  /** The sender address, e.g. no-reply@notify.example.com. */
  from: string;
};

export type MailSettings = {
  /** Put before every subject, e.g. "[DEV]", so mail from a test stand is never mistaken. */
  subjectPrefix?: string | undefined;
} & ({ transport: "none" | "log" } | { transport: "smtp"; smtp: SmtpSettings });

// Mail is still sent inside the HTTP request, so a slow provider must fail fast rather than hold it
// for nodemailer's defaults (minutes).
const SMTP_TIMEOUTS_MS = {
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
};

/**
 * Sends through an SMTP server. Port 465 speaks TLS from the start; any other port must upgrade
 * with STARTTLS, or the send fails: credentials and links never cross the network in clear.
 * `tls` exists for tests against a local server with a self-signed certificate.
 */
export const createSmtpMailer = (
  smtp: SmtpSettings,
  log: Logger,
  tls?: { rejectUnauthorized: boolean },
): Mailer => {
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    requireTLS: smtp.port !== 465,
    auth: { user: smtp.user, pass: smtp.password },
    ...SMTP_TIMEOUTS_MS,
    ...(tls ? { tls } : {}),
  });
  return {
    send: async ({ to, subject, text }) => {
      const info = await transport.sendMail({ from: smtp.from, to, subject, text });
      log.info({ messageId: info.messageId }, "mail sent over SMTP");
    },
  };
};

const withSubjectPrefix = (mailer: Mailer, prefix: string): Mailer => ({
  send: (mail) => mailer.send({ ...mail, subject: `${prefix} ${mail.subject}` }),
});

export const createMailer = (settings: MailSettings, log: Logger): Mailer => {
  const mailer =
    settings.transport === "smtp"
      ? createSmtpMailer(settings.smtp, log)
      : settings.transport === "log"
        ? createLogMailer(log)
        : unconfiguredMailer;
  return settings.subjectPrefix && mailer !== unconfiguredMailer
    ? withSubjectPrefix(mailer, settings.subjectPrefix)
    : mailer;
};
