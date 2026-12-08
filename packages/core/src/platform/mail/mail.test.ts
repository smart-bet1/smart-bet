import type { AddressInfo } from "node:net";
import { SMTPServer } from "smtp-server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { captureLogs } from "../logger/index.ts";
import {
  createLogMailer,
  createMailer,
  createSmtpMailer,
  MailNotConfiguredError,
  type SmtpSettings,
  unconfiguredMailer,
} from "./mail.ts";

const mail = { to: "a@example.com", subject: "Invite", text: "Open https://x/invite?token=t" };

describe("createLogMailer", () => {
  it("prints the whole mail, link included, but keeps the token out of the log", async () => {
    const logs = captureLogs("test");
    const printed: string[] = [];
    await createLogMailer(logs.log, (text) => printed.push(text)).send(mail);

    expect(printed.join("\n")).toContain("a@example.com");
    expect(printed.join("\n")).toContain("https://x/invite?token=t");
    expect(JSON.stringify(logs.lines())).not.toContain("token=t");
    expect(JSON.stringify(logs.lines())).not.toContain("a@example.com");
  });
});

describe("unconfiguredMailer", () => {
  it("fails every send instead of dropping the mail", async () => {
    await expect(unconfiguredMailer.send(mail)).rejects.toBeInstanceOf(MailNotConfiguredError);
  });
});

describe("createMailer", () => {
  it("has no transport unless one is configured", () => {
    const log = captureLogs("test").log;
    expect(createMailer({ transport: "none" }, log)).toBe(unconfiguredMailer);
    expect(createMailer({ transport: "none", subjectPrefix: "[DEV]" }, log)).toBe(
      unconfiguredMailer,
    );
  });

  it("puts the subject prefix before every subject", async () => {
    // The log transport prints to stdout, where the prefixed subject shows.
    const write = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    try {
      await createMailer({ transport: "log", subjectPrefix: "[DEV]" }, captureLogs("t").log).send(
        mail,
      );
      expect(write.mock.calls.map(([text]) => String(text)).join("")).toContain("[DEV] Invite");
    } finally {
      write.mockRestore();
    }
  });
});

// A local SMTP server with STARTTLS (smtp-server's own self-signed certificate) and one account.
describe("createSmtpMailer", () => {
  const received: { from: string; to: string[]; data: string }[] = [];
  const server = new SMTPServer({
    authMethods: ["PLAIN", "LOGIN"],
    onAuth: (auth, _session, done) =>
      auth.username === "key-id" && auth.password === "key-secret"
        ? done(null, { user: auth.username })
        : done(new Error("Invalid credentials")),
    onData: (stream, session, done) => {
      let data = "";
      stream.on("data", (chunk: Buffer) => {
        data += chunk.toString();
      });
      stream.on("end", () => {
        received.push({
          from: session.envelope.mailFrom ? session.envelope.mailFrom.address : "",
          to: session.envelope.rcptTo.map((r) => r.address),
          data,
        });
        done();
      });
    },
    logger: false,
  });
  let settings: SmtpSettings;
  const testTls = { rejectUnauthorized: false };

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.server.address() as AddressInfo;
    settings = {
      host: "127.0.0.1",
      port,
      user: "key-id",
      password: "key-secret",
      from: "no-reply@notify.example.com",
    };
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("sends the mail from the named sender with the subject prefix, over STARTTLS", async () => {
    const logs = captureLogs("test");
    const smtp = {
      transport: "smtp" as const,
      subjectPrefix: "[DEV]",
      smtp: { ...settings, fromName: "Smart Bet" },
    };
    await createMailer(smtp, logs.log, testTls).send(mail);

    const last = received.at(-1);
    expect(last?.from).toBe("no-reply@notify.example.com");
    expect(last?.to).toEqual(["a@example.com"]);
    expect(last?.data).toMatch(/^From: Smart Bet <no-reply@notify\.example\.com>$/m);
    expect(last?.data).toMatch(/^Subject: \[DEV\] Invite$/m);
    expect(last?.data).toContain("https://x/invite?token=t");
    expect(JSON.stringify(logs.lines())).not.toContain("token=t");
    expect(JSON.stringify(logs.lines())).not.toContain("a@example.com");
  });

  it("sends from the bare address when no sender name is set", async () => {
    await createSmtpMailer(settings, captureLogs("test").log, testTls).send(mail);
    expect(received.at(-1)?.data).toMatch(/^From: no-reply@notify\.example\.com$/m);
  });

  it("fails the send when the server refuses the credentials", async () => {
    const mailer = createSmtpMailer(
      { ...settings, password: "wrong" },
      captureLogs("test").log,
      testTls,
    );
    const error = await mailer.send(mail).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: "EAUTH" });
    expect(`${String(error)} ${JSON.stringify(error)}`).not.toContain("wrong");
  });

  it("fails the send when the server cannot upgrade to TLS", async () => {
    const plain = new SMTPServer({
      disabledCommands: ["STARTTLS"],
      authOptional: true,
      logger: false,
    });
    await new Promise<void>((resolve) => plain.listen(0, "127.0.0.1", resolve));
    const { port } = plain.server.address() as AddressInfo;
    try {
      const mailer = createSmtpMailer({ ...settings, port }, captureLogs("test").log, testTls);
      await expect(mailer.send(mail)).rejects.toMatchObject({ code: "ETLS" });
    } finally {
      await new Promise<void>((resolve) => plain.close(() => resolve()));
    }
  });
});
