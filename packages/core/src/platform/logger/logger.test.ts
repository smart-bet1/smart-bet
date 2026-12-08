import { describe, expect, it } from "vitest";
import { captureLogs } from "./capture.ts";
import { redactString } from "./redact.ts";

function capture(level: "info" | "warn" = "info") {
  const logs = captureLogs("test", level);
  return { ...logs, raw: () => logs.lines().join("\n") };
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

  it("uses the redacted error message when an error is logged without a message", () => {
    const { log, records, raw } = capture();
    log.error(new Error("no account for x@y.com"));
    log.error({ err: new Error("no account for z@y.com") });

    expect(records().map((r) => r.msg)).toEqual([
      "no account for [Redacted]",
      "no account for [Redacted]",
    ]);
    expect(records()[0]).toMatchObject({ err: { type: "Error" } });
    expect(raw()).not.toMatch(/[xz]@y\.com/);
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

  it("censors values bound on a child logger and through setBindings", () => {
    const { log, raw } = capture();
    const child = log.child({ email: "eve@example.com", requestId: "r1" });
    child.info("hello");
    child.setBindings({ token: "tok-bound" });
    child.info("again");
    log.setBindings({ password: "root-pw" });
    log.info("root");

    expect(raw()).toContain('"requestId":"r1"');
    for (const secret of ["eve@example.com", "tok-bound", "root-pw"]) {
      expect(raw()).not.toContain(secret);
    }
  });

  it.each([
    ["pwd", { pwd: "v1" }],
    ["passphrase", { keyPassphrase: "v1" }],
    ["session", { sessionId: "v1" }],
    ["auth (exact)", { auth: "v1" }],
    ["pass (exact)", { PASS: "v1" }],
  ])("censors a %s key", (_name, fields) => {
    const { log, raw } = capture();
    log.info(fields, "keys");
    expect(raw()).not.toContain("v1");
    expect(raw()).toContain("[Redacted]");
  });

  it("keeps keys that only contain auth or pass, and sensitive keys that are null", () => {
    const { log, records } = capture();
    log.info({ author: "Ann", passage: "p. 3", password: null, email: undefined }, "kept");
    expect(records()[0]).toMatchObject({ author: "Ann", passage: "p. 3", password: null });
  });

  it.each([
    ["Bearer", "header was Bearer eyJhbGciOi.payload.sig-_x", "header was Bearer [Redacted]"],
    ["Basic", "sent basic dXNlcjpwYXNz= upstream", "sent basic [Redacted] upstream"],
  ])("censors %s credentials inside strings", (_scheme, message, expected) => {
    const { log, records } = capture();
    log.warn(message);
    expect(records()[0]?.msg).toBe(expected);
  });

  it("walks what toJSON returns: URLs with credentials and DTOs", () => {
    const { log, raw, records } = capture();
    const dto = {
      toJSON: () => ({ name: "Ann", password: "dto-pw", contact: "ann@example.com" }),
    };
    log.info(
      { db: new URL("postgres://app:url-pw@db.internal:5432/x"), dto, at: new Date(0) },
      "s",
    );

    expect(records()[0]).toMatchObject({
      db: "postgres://[Redacted]@db.internal:5432/x",
      dto: { name: "Ann", password: "[Redacted]", contact: "[Redacted]" },
      at: "1970-01-01T00:00:00.000Z",
    });
    for (const secret of ["url-pw", "dto-pw", "ann@example.com"]) {
      expect(raw()).not.toContain(secret);
    }
  });

  it("does not mutate the logged object and survives cycles", () => {
    const { log, records } = capture();
    const payload: Record<string, unknown> = { password: "p", keep: "k" };
    payload.self = payload;
    log.info(payload, "cyclic");

    expect(payload.password).toBe("p");
    expect(records()[0]).toMatchObject({ password: "[Redacted]", keep: "k", self: "[Circular]" });
  });

  it.each([
    ["jwt", { idJwt: "v1" }],
    ["bearer", { bearer: "v1" }],
    ["privkey", { tls_privkey: "v1" }],
    ["client_key", { client_key: "v1" }],
    ["signature", { "x-hub-signature": "v1" }],
  ])("censors a %s key", (_name, fields) => {
    const { log, raw } = capture();
    log.info(fields, "keys");
    expect(raw()).not.toContain("v1");
  });

  it("keeps ordinary keys that end in key", () => {
    const { log, records } = capture();
    log.info({ key: "m1", singletonKey: "m1", monkey: "m1" }, "kept");
    expect(records()[0]).toMatchObject({ key: "m1", singletonKey: "m1", monkey: "m1" });
  });

  it("censors sensitive query parameters in a URL object, URL-encoded emails included", () => {
    const { log, raw, records } = capture();
    log.info({ link: new URL("https://h/p?token=qtok&page=2&email=a%40b.com&next=x") }, "link");
    expect(records()[0]?.link).toBe("https://h/p?token=[Redacted]&page=2&email=[Redacted]&next=x");
    expect(raw()).not.toContain("qtok");
    expect(raw()).not.toContain("a%40b.com");
  });

  it("censors sensitive key=value pairs and %40 emails in plain strings", () => {
    const { log, records } = capture();
    log.info("retrying with api_key=k-9 and id=7 for c%40d.org");
    expect(records()[0]?.msg).toBe("retrying with api_key=[Redacted] and id=7 for [Redacted]");
  });

  it("censors the password in a key=value connection string", () => {
    const { log, records } = capture();
    log.info({ conn: "Host=db;Port=5432;Password=c0nn-pw;Username=app" }, "conn");
    expect(records()[0]?.conn).toBe("Host=db;Port=5432;Password=[Redacted];Username=app");
  });

  it("redacts the message after interpolation, so a secret split by %s is caught", () => {
    const { log, raw, records } = capture();
    log.info("connecting to postgres://app:%s@db/x", "split-pw");
    log.info({ attempt: 1 }, "user %s, retry %d", "fan@example.com", 2);
    expect(records()[0]?.msg).toBe("connecting to postgres://[Redacted]@db/x");
    expect(records()[1]).toMatchObject({ attempt: 1, msg: "user [Redacted], retry 2" });
    expect(raw()).not.toContain("split-pw");
  });

  it("redacts an object interpolated with %s instead of using its toString", () => {
    const { log, raw } = capture();
    const user = {
      password: "obj-pw",
      toString: () => "user with password obj-pw",
    };
    log.info("saving %s and %j", user, { token: "tok-j" });
    expect(raw()).not.toContain("obj-pw");
    expect(raw()).not.toContain("tok-j");
  });

  it.each([
    ["single quotes", "Host=db;Password='p w';Port=5432", "Host=db;Password=[Redacted];Port=5432"],
    ["double quotes", 'retry token="abc def" now', "retry token=[Redacted] now"],
    [
      "inspect output",
      "got { q: 'https://h/p?token=abc' }",
      "got { q: 'https://h/p?token=[Redacted]' }",
    ],
    ["a quoted pair", "args 'api_key=k1' ok", "args 'api_key=[Redacted]' ok"],
  ])("censors a quoted or quote-bounded value whole (%s)", (_case, message, expected) => {
    const { log, records } = capture();
    log.info(message);
    expect(records()[0]?.msg).toBe(expected);
  });
});

describe("message formatting", () => {
  it("keeps %% literal without arguments and turns it into % with them", () => {
    const { log, records } = capture();
    log.info("100%% done");
    log.info("%d%% of %s", 50, "jobs");
    expect(records().map((r) => r.msg)).toEqual(["100%% done", "50% of jobs"]);
  });

  it("appends and redacts arguments that have no placeholder", () => {
    const { log, records } = capture();
    // pino's types reject arguments without a placeholder; callers can still pass them.
    const info = log.info.bind(log) as (...args: unknown[]) => void;
    info("login failed", "fan@example.com", { password: "x-pw" });
    expect(records()[0]?.msg).toBe("login failed [Redacted] { password: '[Redacted]' }");
  });

  it("prints %o as one-line JSON, like pino", () => {
    const { log, records } = capture();
    log.info("payload %o", { a: { b: [1, 2] }, token: "t-1" });
    expect(records()[0]?.msg).toBe('payload {"a":{"b":[1,2]},"token":"[Redacted]"}');
  });

  it("prints an Error given to %s on one line, redacted", () => {
    const { log, lines, records } = capture();
    log.warn("retrying after %s", new Error("no account for fan@example.com"));
    const msg = String(records()[0]?.msg);
    expect(msg).toMatch(/^retrying after \{ type: 'Error', message: 'no account for \[Redacted\]'/);
    expect(msg).not.toContain("\n");
    expect(lines()).toHaveLength(1);
  });

  it("keeps a large object given to %s on one line", () => {
    const { log, records } = capture();
    const big = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`field${i}`, i]));
    log.info("state %s", big);
    expect(String(records()[0]?.msg)).not.toContain("\n");
  });
});

// Up to about a second per case when idle; a busy machine must not turn that into a timeout.
describe("redaction cost", { timeout: 30_000 }, () => {
  const repeatTo = (unit: string, length: number) =>
    unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
  const timed = (inputs: readonly string[]) => {
    const started = performance.now();
    for (const input of inputs) redactString(input);
    return performance.now() - started;
  };

  // Same character count on both sides (one 8n string vs eight n strings): linear is about 1x,
  // quadratic about 8x, so the limit sits at 3. Many alternating samples, fastest of each, so load
  // slows both sides alike.
  it.each([
    ["a word", "a"],
    ["a hex string", "0123456789abcdef"],
    ["a path", "/ab.cd-"],
    ["quote openers", ' a="'],
    ["@ signs", "a@"],
    ["open parentheses", "(("],
    ["encoded @ signs", "a%40"],
    ["schemes without hosts", "(a://:"],
    ["bare pairs", " a="],
  ])("redacts %s in linear time", (_name, unit) => {
    const n = 25_000;
    const pieces = Array.from({ length: 8 }, () => repeatTo(unit, n));
    const whole = [repeatTo(unit, 8 * n)];
    let piecesTime = Number.POSITIVE_INFINITY;
    let wholeTime = Number.POSITIVE_INFINITY;
    for (let round = 0; round < 20; round += 1) {
      piecesTime = Math.min(piecesTime, timed(pieces));
      wholeTime = Math.min(wholeTime, timed(whole));
    }
    expect(wholeTime / piecesTime).toBeLessThan(3);
  });
});

describe("length and boundary cases", () => {
  it.each([
    ["a 1,000-character quoted token", `x token="${"j".repeat(1000)}" ok`, "x token=[Redacted] ok"],
    ["an unclosed quote", 'x token="abc def', "x token=[Redacted] def"],
    ["a comma-separated pair", "a=1,password=secret", "a=1,password=[Redacted]"],
    ["pairs inside parentheses", "f(a=1,password=s2)", "f(a=1,password=[Redacted])"],
    ["a non-sensitive pair", "page=2,sort=asc", "page=2,sort=asc"],
    [
      "an email after encoded spaces",
      "?msg=Please%20contact%20the%20support%20team%20about%20my%20account%20john%40x.com",
      // The match runs back up to 64 characters, so nearby words go too: censoring more is safe.
      "?msg=Please%20[Redacted]",
    ],
    [
      "a 300-character URL password",
      `postgres://u:${"p".repeat(300)}@h/db`,
      "postgres://[Redacted]@h/db",
    ],
    ["a 5,000-character Bearer token", `Bearer ${"t".repeat(5000)}`, "Bearer [Redacted]"],
  ])("censors %s", (_case, input, expected) => {
    expect(redactString(input)).toBe(expected);
  });

  it("censors a quoted value up to a line break, the rest of which is a known gap", () => {
    const out = redactString("token='abc\ndef'");
    expect(out).toBe("token=[Redacted]\ndef'");
    expect(out).not.toContain("abc");
  });
});
