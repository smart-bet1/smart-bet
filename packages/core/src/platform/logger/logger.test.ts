import { describe, expect, it } from "vitest";
import { createLogger } from "./logger.ts";

function capture(level: "info" | "debug" | "warn" = "info") {
  const chunks: string[] = [];
  const log = createLogger({
    service: "test",
    level,
    destination: { write: (chunk) => void chunks.push(chunk) },
  });
  const lines = () => chunks.join("").split("\n").filter(Boolean);
  const records = () => lines().map((line) => JSON.parse(line) as Record<string, unknown>);
  return { log, lines, records, raw: () => chunks.join("") };
}

describe("createLogger", () => {
  it("writes one JSON object per line with level, time, service and message", () => {
    const { log, lines, records } = capture();
    log.info("first");
    log.warn({ count: 2 }, "second");

    expect(lines()).toHaveLength(2);
    const [first, second] = records();
    expect(first).toEqual({
      level: "info",
      time: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
      service: "test",
      msg: "first",
    });
    expect(second).toMatchObject({ level: "warn", count: 2, msg: "second" });
  });

  it("drops lines below the configured level", () => {
    const { log, records } = capture("warn");
    log.info("hidden");
    log.warn("shown");
    expect(records().map((r) => r.msg)).toEqual(["shown"]);
  });

  it("carries correlation IDs bound on a child logger", () => {
    const { log, records } = capture();
    log.child({ requestId: "req-1", userId: "u-7", jobId: "job-3" }).info("work");
    expect(records()[0]).toMatchObject({ requestId: "req-1", userId: "u-7", jobId: "job-3" });
  });

  it("logs an error with type, message, stack, its cause and context", () => {
    const { log, records } = capture();
    const err = new TypeError("boom", { cause: new Error("root cause") });
    log.error({ err, queue: "q" }, "job failed");

    const [record] = records();
    expect(record).toMatchObject({ level: "error", msg: "job failed", queue: "q" });
    expect(record?.err).toMatchObject({
      type: "TypeError",
      message: "boom: root cause",
      stack: expect.stringMatching(/TypeError: boom[\s\S]*caused by: Error: root cause/),
    });
  });

  it("uses the error message when an error is logged without one", () => {
    const { log, records } = capture();
    log.error(new Error("no message given"));
    expect(records()[0]).toMatchObject({ msg: "no message given", err: { type: "Error" } });
  });
});

describe("redaction", () => {
  it("censors passwords, tokens, secrets, cookies and emails at any depth and in any case", () => {
    const { log, records, raw } = capture();
    log.info(
      {
        password: "hunter2",
        user: { id: "u1", Email: "ann@example.com", profile: { newPassword: "s3cret-pw" } },
        headers: { Authorization: "Bearer abc.def", cookie: "sid=xyz", "x-api-key": "k-123" },
        oauth: { accessToken: "tok-1", refresh_token: "tok-2", clientSecret: "cs-1" },
        list: [{ token: "tok-3" }],
      },
      "login",
    );

    expect(records()[0]).toMatchObject({
      password: "[Redacted]",
      user: { id: "u1", Email: "[Redacted]", profile: { newPassword: "[Redacted]" } },
      headers: { Authorization: "[Redacted]", cookie: "[Redacted]", "x-api-key": "[Redacted]" },
      oauth: { accessToken: "[Redacted]", refresh_token: "[Redacted]", clientSecret: "[Redacted]" },
      list: [{ token: "[Redacted]" }],
    });
    for (const secret of ["hunter2", "ann@example.com", "s3cret-pw", "abc.def", "sid=xyz"]) {
      expect(raw()).not.toContain(secret);
    }
    for (const secret of ["k-123", "tok-1", "tok-2", "tok-3", "cs-1"]) {
      expect(raw()).not.toContain(secret);
    }
  });

  it("censors emails and URL passwords inside messages, values and error stacks", () => {
    const { log, raw, records } = capture();
    log.info({ note: "contact bob.smith+bets@mail.example.org" }, "user %s signed up", "a@b.io");
    log.error(
      { err: new Error("connect postgres://app:pa55word@db.internal:5432/x failed for c@d.com") },
      "db down",
    );

    expect(records()[0]).toMatchObject({
      note: "contact [Redacted]",
      msg: "user [Redacted] signed up",
    });
    expect(records()[1]?.err).toMatchObject({
      message: "connect postgres://[Redacted]@db.internal:5432/x failed for [Redacted]",
    });
    for (const secret of ["bob.smith", "a@b.io", "pa55word", "c@d.com"]) {
      expect(raw()).not.toContain(secret);
    }
  });

  it("censors values bound on a child logger", () => {
    const { log, raw } = capture();
    log.child({ email: "eve@example.com", requestId: "r1" }).info("hello");
    expect(raw()).not.toContain("eve@example.com");
    expect(raw()).toContain('"requestId":"r1"');
  });

  it("does not mutate the logged object and survives cycles", () => {
    const { log, records } = capture();
    const payload: Record<string, unknown> = { password: "p", keep: "k" };
    payload.self = payload;
    log.info(payload, "cyclic");

    expect(payload.password).toBe("p");
    expect(records()[0]).toMatchObject({ password: "[Redacted]", keep: "k", self: "[Circular]" });
  });
});
