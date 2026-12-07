// Outgoing email behind one interface. The real provider comes with
// https://linear.app/smart-bet/issue/SMA-10; until then development prints mail to the console.

export type Mail = { to: string; subject: string; text: string };

export type Mailer = { send: (mail: Mail) => Promise<void> };

export class MailNotConfiguredError extends Error {
  override name = "MailNotConfiguredError";
}

type Print = (line: string) => void;

/**
 * Development only: prints the whole message, links and their tokens included, so a developer can
 * follow them. Config refuses this transport in production.
 */
export const createLogMailer = (print: Print = console.info): Mailer => ({
  send: async ({ to, subject, text }) => {
    print(`[mail] to: ${to}\n[mail] subject: ${subject}\n${text}`);
  },
});

/** No transport configured: every send fails, so mail is never dropped silently. */
export const unconfiguredMailer: Mailer = {
  send: async () => {
    throw new MailNotConfiguredError("No mail transport is configured (MAIL_TRANSPORT)");
  },
};

export const createMailer = (transport: "log" | "none"): Mailer =>
  transport === "log" ? createLogMailer() : unconfiguredMailer;
