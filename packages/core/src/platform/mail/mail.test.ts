import { describe, expect, it } from "vitest";
import { captureLogs } from "../logger/index.ts";
import {
  createLogMailer,
  createMailer,
  MailNotConfiguredError,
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
    expect(createMailer("none", captureLogs("test").log)).toBe(unconfiguredMailer);
  });
});
