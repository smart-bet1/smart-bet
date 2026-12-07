import { describe, expect, it } from "vitest";
import { createLogMailer, createMailer, MailNotConfiguredError, unconfiguredMailer } from "./mail.ts";

const mail = { to: "a@example.com", subject: "Invite", text: "Open https://x/invite?token=t" };

describe("createLogMailer", () => {
  it("prints the recipient, subject and text, link included", async () => {
    const lines: string[] = [];
    await createLogMailer((line) => lines.push(line)).send(mail);
    expect(lines.join("\n")).toContain("a@example.com");
    expect(lines.join("\n")).toContain("https://x/invite?token=t");
  });
});

describe("unconfiguredMailer", () => {
  it("fails every send instead of dropping the mail", async () => {
    await expect(unconfiguredMailer.send(mail)).rejects.toBeInstanceOf(MailNotConfiguredError);
  });
});

describe("createMailer", () => {
  it("has no transport unless one is configured", () => {
    expect(createMailer("none")).toBe(unconfiguredMailer);
  });
});
